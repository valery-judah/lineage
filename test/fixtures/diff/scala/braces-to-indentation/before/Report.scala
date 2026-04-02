object Report {
  def render(rows: List[Row]): String = {
    val lines = rows.map { row =>
      s"${row.name}: ${row.value}"
    }
    lines.mkString("\n")
  }
}
