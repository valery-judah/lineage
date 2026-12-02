// Runs PyCharm's own diff code on pairs of files, the way its side by side diff viewer does with
// the default settings ("Do not ignore" whitespace, "Highlight words"). It calls the classes in
// the IDE's lib/intellij.platform.util.diff.jar and repeats the few steps of
// ComparisonManagerImpl that need the rest of the IDE. scripts/compare-pycharm.mjs runs it with
// the Java runtime that comes with PyCharm:
//
//   java --class-path "<PyCharm.app>/Contents/lib/*" PyCharmDiff.java before1 after1 [before2 after2 ...]
//
// Prints a JSON array with one entry per pair: the changed blocks, each with its lines
// [start, end) on both sides (0-based), and the changed words inside it as
// [start1, end1, start2, end2] offsets in the two texts. "words" is null for a block without word
// highlighting, such as one with lines on one side only. Line breaks are converted to "\n" first,
// as PyCharm's editor does.

import com.intellij.diff.comparison.ByLineRt;
import com.intellij.diff.comparison.ByWordRt;
import com.intellij.diff.comparison.CancellationChecker;
import com.intellij.diff.comparison.ComparisonPolicy;
import com.intellij.diff.comparison.ComparisonUtil;
import com.intellij.diff.comparison.iterables.FairDiffIterable;
import com.intellij.diff.fragments.DiffFragment;
import com.intellij.diff.util.Range;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

public class PyCharmDiff {
  private static final ComparisonPolicy POLICY = ComparisonPolicy.DEFAULT;
  private static final CancellationChecker CHECKER = CancellationChecker.EMPTY;
  /** ComparisonManagerImpl stops comparing words after this many blocks that are too big. */
  private static final int MAX_BAD_LINES = 3;

  /** A changed block. Offsets are in the whole text; `words` is null when words aren't compared. */
  record Block(int start1, int end1, int start2, int end2,
               int offset1, int endOffset1, int offset2, int endOffset2,
               List<int[]> words) {}

  /** Start and end offsets of each line, without its line break. */
  record Lines(String text, int[] starts, int[] ends) {
    static Lines of(String text) {
      List<Integer> starts = new ArrayList<>();
      List<Integer> ends = new ArrayList<>();
      int start = 0;
      for (int i = 0; i < text.length(); i++) {
        if (text.charAt(i) == '\n') {
          starts.add(start);
          ends.add(i);
          start = i + 1;
        }
      }
      starts.add(start);
      ends.add(text.length());
      return new Lines(text, starts.stream().mapToInt(Integer::intValue).toArray(),
                       ends.stream().mapToInt(Integer::intValue).toArray());
    }

    int count() {
      return starts.length;
    }

    /** The end of a line, after its line break when it has one. */
    int endWithBreak(int line) {
      return line < count() - 1 ? ends[line] + 1 : ends[line];
    }

    List<CharSequence> contents() {
      List<CharSequence> result = new ArrayList<>();
      for (int i = 0; i < count(); i++) result.add(text.subSequence(starts[i], ends[i]));
      return result;
    }

    /** Offsets of lines [start, end), as ComparisonManagerImpl.getOffsets computes them. */
    int[] offsets(int start, int end) {
      if (start == end) {
        int offset = start < count() ? starts[start] : endWithBreak(count() - 1);
        return new int[]{offset, offset};
      }
      return new int[]{starts[start], endWithBreak(end - 1)};
    }
  }

  public static void main(String[] args) throws Exception {
    StringBuilder out = new StringBuilder("[");
    for (int i = 0; i + 1 < args.length; i += 2) {
      if (i > 0) out.append(",\n");
      String text1 = read(args[i]);
      String text2 = read(args[i + 1]);
      out.append(toJson(compare(text1, text2)));
    }
    System.out.println(out.append("]"));
  }

  private static String read(String path) throws Exception {
    String text = Files.readString(Path.of(path), StandardCharsets.UTF_8);
    return text.replace("\r\n", "\n").replace('\r', '\n');
  }

  /** ComparisonManagerImpl.compareLinesInner with "Highlight words", then processBlocks with squash. */
  static List<Block> compare(String text1, String text2) {
    Lines lines1 = Lines.of(text1);
    Lines lines2 = Lines.of(text2);
    FairDiffIterable iterable = ByLineRt.compare(lines1.contents(), lines2.contents(), POLICY, CHECKER);

    List<Block> blocks = new ArrayList<>();
    int tooBig = 0;
    for (Range range : iterable.iterateChanges()) {
      int[] offsets1 = lines1.offsets(range.start1, range.end1);
      int[] offsets2 = lines2.offsets(range.start2, range.end2);
      Block block = new Block(range.start1, range.end1, range.start2, range.end2,
                              offsets1[0], offsets1[1], offsets2[0], offsets2[1], null);
      try {
        blocks.addAll(innerFragments(block, text1, text2, tooBig < MAX_BAD_LINES));
      }
      catch (RuntimeException e) { // DiffTooBigException
        blocks.add(block);
        tooBig++;
      }
    }
    return squash(blocks);
  }

  /** ComparisonManagerImpl.createInnerFragments for one block, with InnerFragmentsPolicy.WORDS. */
  private static List<Block> innerFragments(Block block, String text1, String text2, boolean tryWords) {
    CharSequence sub1 = text1.subSequence(block.offset1(), block.endOffset1());
    CharSequence sub2 = text2.subSequence(block.offset2(), block.endOffset2());
    if (block.start1() == block.end1() || block.start2() == block.end2()) {
      if (ComparisonUtil.isEqualTexts(sub1, sub2, POLICY)) return List.of(withWords(block, List.of()));
      return List.of(block);
    }
    if (!tryWords) return List.of(block);

    List<ByWordRt.LineBlock> lineBlocks = ByWordRt.compareAndSplit(sub1, sub2, POLICY, CHECKER);
    List<Block> result = new ArrayList<>();
    int line1 = block.start1();
    int line2 = block.start2();
    for (int i = 0; i < lineBlocks.size(); i++) {
      ByWordRt.LineBlock lineBlock = lineBlocks.get(i);
      boolean last = i == lineBlocks.size() - 1;
      int end1 = last ? block.end1() : line1 + lineBlock.newlines1;
      int end2 = last ? block.end2() : line2 + lineBlock.newlines2;
      List<int[]> words = new ArrayList<>();
      for (DiffFragment fragment : lineBlock.fragments) {
        words.add(new int[]{
          block.offset1() + lineBlock.offsets.start1 + fragment.getStartOffset1(),
          block.offset1() + lineBlock.offsets.start1 + fragment.getEndOffset1(),
          block.offset2() + lineBlock.offsets.start2 + fragment.getStartOffset2(),
          block.offset2() + lineBlock.offsets.start2 + fragment.getEndOffset2(),
        });
      }
      result.add(new Block(line1, end1, line2, end2,
                           block.offset1() + lineBlock.offsets.start1, block.offset1() + lineBlock.offsets.end1,
                           block.offset2() + lineBlock.offsets.start2, block.offset2() + lineBlock.offsets.end2,
                           words));
      line1 = end1;
      line2 = end2;
    }
    return result;
  }

  private static Block withWords(Block block, List<int[]> words) {
    return new Block(block.start1(), block.end1(), block.start2(), block.end2(),
                     block.offset1(), block.endOffset1(), block.offset2(), block.endOffset2(), words);
  }

  /** ComparisonManagerImpl.processBlocks with squash: joins blocks that touch, and their words. */
  private static List<Block> squash(List<Block> blocks) {
    List<Block> result = new ArrayList<>();
    int start = 0;
    for (int i = 1; i <= blocks.size(); i++) {
      if (i < blocks.size() && touches(blocks.get(i - 1), blocks.get(i))) continue;
      result.add(join(blocks.subList(start, i)));
      start = i;
    }
    return result;
  }

  private static boolean touches(Block a, Block b) {
    return a.end1() == b.start1() && a.end2() == b.start2() &&
           a.endOffset1() == b.offset1() && a.endOffset2() == b.offset2();
  }

  private static Block join(List<Block> blocks) {
    if (blocks.size() == 1) return blocks.get(0);
    Block first = blocks.get(0);
    Block last = blocks.get(blocks.size() - 1);
    List<int[]> words = new ArrayList<>();
    for (Block block : blocks) {
      List<int[]> own = block.words() != null ? block.words()
        : List.of(new int[]{block.offset1(), block.endOffset1(), block.offset2(), block.endOffset2()});
      for (int[] word : own) {
        int[] previous = words.isEmpty() ? null : words.get(words.size() - 1);
        if (previous != null && previous[1] == word[0] && previous[3] == word[2]) {
          words.set(words.size() - 1, new int[]{previous[0], word[1], previous[2], word[3]});
        }
        else {
          words.add(word);
        }
      }
    }
    return new Block(first.start1(), last.end1(), first.start2(), last.end2(),
                     first.offset1(), last.endOffset1(), first.offset2(), last.endOffset2(), words);
  }

  private static String toJson(List<Block> blocks) {
    StringBuilder json = new StringBuilder("[");
    for (int i = 0; i < blocks.size(); i++) {
      Block b = blocks.get(i);
      if (i > 0) json.append(',');
      json.append("{\"lines\":[").append(b.start1()).append(',').append(b.end1()).append(',')
        .append(b.start2()).append(',').append(b.end2()).append("],\"words\":");
      if (b.words() == null) {
        json.append("null");
      }
      else {
        json.append('[');
        for (int j = 0; j < b.words().size(); j++) {
          int[] w = b.words().get(j);
          if (j > 0) json.append(',');
          json.append('[').append(w[0]).append(',').append(w[1]).append(',')
            .append(w[2]).append(',').append(w[3]).append(']');
        }
        json.append(']');
      }
      json.append('}');
    }
    return json.append(']').toString();
  }
}
