package shop

final case class Item(name: String, price: BigDecimal, quantity: Int)

object Cart {
  def cartTotal(items: Seq[Item]): BigDecimal = {
    var sum = BigDecimal(0)
    for (x <- items) {
      sum += x.price * x.quantity
    }
    sum
  }

  def itemCount(xs: Seq[Item]): Int = xs.map(_.quantity).sum
}
