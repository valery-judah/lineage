export interface Order {
  id: string;
  customerId: string;
  items: readonly Item[];
  total: number;
  discount?: number;
  createdAt: Date;
}

export type Status = 'new' | 'paid' | 'shipped' | 'cancelled';
