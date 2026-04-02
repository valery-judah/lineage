object Ranking {
  def topCustomers(orders: Seq[Order]): Seq[String] =
    orders
      .groupBy(_.customer)
      .map { case (customer, list) => customer -> list.map(_.total).sum }
      .toSeq
      .sortBy(-_._2)
      .take(10)
      .map(_._1)
}
