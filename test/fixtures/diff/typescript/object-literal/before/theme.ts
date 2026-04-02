export const theme = {
  colors: { primary: '#0055ff', background: '#ffffff' },
  spacing: [0, 4, 8, 16],
  font: {
    family: 'Inter',
    size: 14,
  },
};

export function button(label: string) {
  return { label, padding: theme.spacing[2], color: theme.colors.primary };
}
