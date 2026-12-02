export interface Todo {
  id: number;
  title: string;
  createdAt: Date;
  done: boolean;
}

export class TodoStore {
  private todos: Todo[] = [];
  private nextId = 1;

  list(filter: 'all' | 'open' | 'done' = 'all'): Todo[] {
    if (filter === 'all') return [...this.todos];
    return this.todos.filter((t) => (filter === 'done' ? t.done : !t.done));
  }

  add(title: string): Todo {
    const todo = { id: this.nextId++, title, done: false, createdAt: new Date() };
    this.todos.push(todo);
    return todo;
  }

  remove(id: number): void {
    this.todos = this.todos.filter((t) => t.id !== id);
  }

  toggle(id: number): void {
    const todo = this.todos.find((t) => t.id === id);
    if (todo) todo.done = !todo.done;
  }
}
