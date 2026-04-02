object Shapes {
  def describe(shape: Shape): String = shape match {
    case Circle(r) if r > 0 => s"circle of radius $r"
    case Square(side) => s"square of side $side"
    case Rectangle(w, h) => s"rectangle of $w by $h"
    case _ => "unknown shape"
  }
}
