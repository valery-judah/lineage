package shop

final case class Item(name: String, price: BigDecimal, quantity: Int)

object Cart {
  def cartTotal(xs: Seq[Item]): BigDecimal = {
    var s = BigDecimal(0)
    for (x <- xs) {
      s += x.price * x.quantity
    }
    s
  }

  def itemCount(xs: Seq[Item]): Int = xs.map(_.quantity).sum
}
