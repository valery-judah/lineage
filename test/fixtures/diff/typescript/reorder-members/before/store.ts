export interface Todo {
  id: number;
  title: string;
  done: boolean;
  createdAt: Date;
}

export class TodoStore {
  private todos: Todo[] = [];
  private nextId = 1;

  add(title: string): Todo {
    const todo = { id: this.nextId++, title, done: false, createdAt: new Date() };
    this.todos.push(todo);
    return todo;
  }

  toggle(id: number): void {
    const todo = this.todos.find((t) => t.id === id);
    if (todo) todo.done = !todo.done;
  }

  remove(id: number): void {
    this.todos = this.todos.filter((t) => t.id !== id);
  }

  list(filter: 'all' | 'open' | 'done' = 'all'): Todo[] {
    if (filter === 'all') return [...this.todos];
    return this.todos.filter((t) => (filter === 'done' ? t.done : !t.done));
  }
}
