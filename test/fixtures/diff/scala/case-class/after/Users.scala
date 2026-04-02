case class User(id: Long, name: String, email: Option[String], admin: Boolean = false)

case class Team(name: String, members: List[User]) {
  def size: Int = members.size
  def admins: List[User] = members.filter(_.admin)
}

object User {
  def guest: User = User(0, "guest", None)
}
