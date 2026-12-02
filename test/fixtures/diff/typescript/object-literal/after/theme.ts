export const theme = {
  colors: { primary: '#0044cc', background: '#ffffff', text: '#111111' },
  spacing: [0, 4, 8, 16, 32],
  font: {
    family: 'Inter',
    weight: 500,
    size: 14,
  },
};

export function button(label: string, disabled = false) {
  return { label, disabled, padding: theme.spacing[2], color: theme.colors.primary };
}
