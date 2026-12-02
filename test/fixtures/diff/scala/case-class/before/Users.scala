case class User(id: Long, name: String, email: String)

case class Team(name: String, members: List[User]) {
  def size: Int = members.size
}

object User {
  def guest: User = User(0, "guest", "")
}
