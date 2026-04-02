object Orders {
  def orderTotal(userId: Long): Future[BigDecimal] =
    for {
      user <- users.find(userId)
      orders <- ordersOf(user)
    } yield orders.map(_.total).sum
}
