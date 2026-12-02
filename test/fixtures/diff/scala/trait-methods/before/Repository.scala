trait Repository[A] {
  def find(id: Long): Option[A]
  def save(item: A): Unit
}

class MemoryRepository[A] extends Repository[A] {
  private val items = mutable.Map.empty[Long, A]

  def find(id: Long): Option[A] = items.get(id)

  def save(item: A): Unit = items(nextId()) = item
}
