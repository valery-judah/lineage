object Receipts {
  def summary(order: Order): String =
    s"Order ${order.id}: ${order.items.size} items, total ${order.total}"

  def receipt(order: Order): String =
    f"Total: ${order.total}%.2f EUR"
}
