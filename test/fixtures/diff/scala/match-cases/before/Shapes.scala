object Shapes {
  def describe(shape: Shape): String = shape match {
    case Circle(r) => s"circle of radius $r"
    case Square(side) => s"square of side $side"
    case _ => "unknown shape"
  }
}
