package stats

object Stats {
  def average(values: Seq[Double]): Double = {
    if (values.isEmpty) return Double.NaN
    sum(values) / values.size
  }

  def sum(values: Seq[Double]): Double =
    values.foldLeft(0.0)(_ + _)

  def max(values: Seq[Double]): Option[Double] =
    if (values.isEmpty) None else Some(values.max)

  def variance(values: Seq[Double]): Double = {
    val mean = average(values)
    values.map(v => math.pow(v - mean, 2)).sum / values.size
  }
}
