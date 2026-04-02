package geometry

trait Shape {
  def name: String
  def area: Double
  def perimeter: Double
}

final case class Rectangle(width: Double, height: Double) extends Shape {
  def name: String = "rectangle"

  def area: Double = width * height

  def perimeter: Double = 2 * (width + height)

  def isSquare: Boolean = width == height
}
