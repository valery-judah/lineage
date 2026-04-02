interface CartItem {
  sku: string;
  price: number;
  quantity: number;
}

export function cartTotal(items: CartItem[], couponPercent = 0): number {
  let sum = 0;
  for (const item of items) {
    sum += item.price * item.quantity;
  }
  if (couponPercent > 0) {
    sum -= (sum * couponPercent) / 100;
  }
  return Math.round(sum * 100) / 100;
}

export function itemCount(arr: CartItem[]): number {
  return arr.reduce((count, item) => count + item.quantity, 0);
}
