object Ranking {
  def topCustomers(orders: Seq[Order], limit: Int = 10): Seq[String] =
    orders
      .filter(_.paid)
      .groupBy(_.customer)
      .map { case (customer, list) => customer -> list.map(_.total).sum }
      .toSeq
      .sortBy { case (_, total) => -total }
      .take(limit)
      .map(_._1)
}
