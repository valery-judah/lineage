object Orders {
  def orderTotal(userId: Long, since: LocalDate): Future[BigDecimal] =
    for {
      user <- users.find(userId)
      orders <- ordersOf(user)
      recent = orders.filter(_.date.isAfter(since))
      if recent.nonEmpty
    } yield recent.map(_.total).sum
}
