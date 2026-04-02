export interface Order {
  id: string;
  customer: string;
  items: Item[];
  total: number;
  createdAt: Date;
}

export type Status = 'new' | 'paid' | 'shipped';
