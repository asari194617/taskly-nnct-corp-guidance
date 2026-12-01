import { TextField } from "@openameba/spindle-ui/Form/TextField";
import { Icon } from "./icons";

export default function CompanySearchField({
  value,
  onChange,
  onClick,
}: {
  value: string;
  onChange: (value: string) => void;
  onClick?: () => void;
}) {
  return (
    <label className="search-field" htmlFor="company-search">
      <span className="sr-only">企業名・業種・ブース番号で検索</span>
      <span className="company-search-icon" aria-hidden="true">
        <Icon name="search" size={20} />
      </span>
      <TextField
        id="company-search"
        type="search"
        placeholder="企業名・業種・ブース番号で検索"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onClick={onClick}
      />
    </label>
  );
}
