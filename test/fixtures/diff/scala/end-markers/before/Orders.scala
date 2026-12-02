package shop.orders

enum Status:
  case Open, Paid, Shipped

final case class Order(id: Long, status: Status, total: BigDecimal)

object Orders:
  def open(orders: List[Order]): List[Order] =
    orders.filter(_.status == Status.Open)

  def revenue(orders: List[Order]): BigDecimal =
    val paid = orders.filter(_.status != Status.Open)
    paid.map(_.total).sum

  extension (order: Order)
    def isPaid: Boolean = order.status != Status.Open
