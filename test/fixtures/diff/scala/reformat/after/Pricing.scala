package shop.pricing

import scala.math.BigDecimal.RoundingMode

final case class LineItem(
    sku: String,
    quantity: Int,
    unitPrice: BigDecimal,
    discount: Option[BigDecimal],
)

object Pricing {
  val TaxRate: BigDecimal = BigDecimal("0.2")

  def lineTotal(item: LineItem): BigDecimal = {
    val gross = item.unitPrice * item.quantity
    item.discount.fold(gross)(d => gross - d).max(BigDecimal(0))
  }

  def invoiceTotal(
      items: Seq[LineItem],
      taxRate: BigDecimal = TaxRate,
      rounding: RoundingMode.Value = RoundingMode.HALF_UP,
  ): BigDecimal = {
    val subtotal = items.map(lineTotal).sum
    (subtotal * (1 + taxRate)).setScale(2, rounding)
  }

  def summary(items: Seq[LineItem]): Map[String, BigDecimal] = Map(
    "subtotal" -> items.map(lineTotal).sum,
    "total" -> invoiceTotal(items),
  )
}
