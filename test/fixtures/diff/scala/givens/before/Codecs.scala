object Codecs {
  implicit val userCodec: Codec[User] = deriveCodec[User]
  implicit val orderCodec: Codec[Order] = deriveCodec[Order]

  def encode[A](value: A)(implicit codec: Codec[A]): Json = codec.encode(value)
}
