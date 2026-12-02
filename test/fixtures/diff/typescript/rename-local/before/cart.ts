interface CartItem {
  sku: string;
  price: number;
  quantity: number;
}

export function cartTotal(arr: CartItem[], couponPercent = 0): number {
  let s = 0;
  for (const item of arr) {
    s += item.price * item.quantity;
  }
  if (couponPercent > 0) {
    s -= (s * couponPercent) / 100;
  }
  return Math.round(s * 100) / 100;
}

export function itemCount(arr: CartItem[]): number {
  return arr.reduce((count, item) => count + item.quantity, 0);
}
