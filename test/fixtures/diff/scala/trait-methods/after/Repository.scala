trait Repository[A] {
  def find(id: Long): Option[A]
  def findAll(): Seq[A]
  def save(item: A): Long
}

class MemoryRepository[A] extends Repository[A] {
  private val items = mutable.Map.empty[Long, A]

  def find(id: Long): Option[A] = items.get(id)

  def findAll(): Seq[A] = items.values.toSeq

  def save(item: A): Long = {
    val id = nextId()
    items(id) = item
    id
  }
}
