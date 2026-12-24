import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from 'cn';

export default function FieldSelect({ value, onChange, options, className = '', placeholder = 'Select…', disabled = false, title }) {
  const items = Object.fromEntries(options.map((o) => [o.value, o.label]));
  return (
    <Select value={value || null} onValueChange={onChange} items={items} disabled={disabled}>
      <SelectTrigger size="sm" className={cn('w-full min-w-0', className)} title={title || options.find((o) => o.value === value)?.label}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const fieldOptions = (schema, selected = '') => {
  const paths = schema.map((x) => x.path);
  if (selected && !paths.includes(selected)) paths.unshift(selected);
  return paths.map((p) => ({ value: p, label: p }));
};
