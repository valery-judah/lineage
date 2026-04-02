package geometry

trait Shape {
  def area: Double
  def perimeter: Double
  def name: String
}

final case class Rectangle(width: Double, height: Double) extends Shape {
  def isSquare: Boolean = width == height

  def name: String = "rectangle"

  def perimeter: Double = 2 * (width + height)

  def area: Double = width * height
}
