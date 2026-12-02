type Handler = (event: { type: string; payload?: unknown }) => void;

export const onSave: Handler = (event) => {
  console.log('saving', event.payload);
};

export const onDelete = (id: string, force = false) => {
  if (!force && !confirm(`Delete ${id}?`)) return false;
  console.log('deleting', id);
  return true;
};

export const onRename = (from: string, to: string) => console.log('renaming', from, 'to', to);
