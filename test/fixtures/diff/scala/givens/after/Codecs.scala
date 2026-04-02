object Codecs {
  given userCodec: Codec[User] = deriveCodec[User]
  given orderCodec: Codec[Order] = deriveCodec[Order]

  def encode[A](value: A)(using codec: Codec[A]): Json = codec.encode(value)
}
