import { Check } from "lucide-react";
import { COMPARE_ROWS, type CompareCell } from "@/lib/pricing-compare";

function Cell({ value }: { value: CompareCell }) {
  if (value === true) {
    return (
      <>
        <Check
          className="inline-block"
          size={18}
          strokeWidth={3}
          aria-hidden="true"
        />
        <span className="sr-only">Included</span>
      </>
    );
  }
  if (value === false) {
    return (
      <>
        <span aria-hidden="true" className="text-slate/60">
          –
        </span>
        <span className="sr-only">Not included</span>
      </>
    );
  }
  return <span className="font-bold">{value}</span>;
}

/** The Free and Premium table. Server component, no state. Row names are row headers so a screen reader says them with each cell. */
export function CompareTable() {
  return (
    <div className="bg-white border border-rule rounded-2xl overflow-x-auto">
      <table className="w-full text-left border-collapse text-[15px]">
        <caption className="sr-only">What Free and Premium include</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="py-4 px-4 sm:px-6 text-xs font-bold text-slate"
            >
              What you get
            </th>
            <th
              scope="col"
              className="py-4 px-3 w-32 text-center font-extrabold"
            >
              Free
            </th>
            <th
              scope="col"
              className="py-4 px-3 w-40 text-center font-extrabold bg-gold-soft rounded-t-xl"
            >
              Premium
            </th>
          </tr>
        </thead>
        <tbody>
          {COMPARE_ROWS.map((row) => (
            <tr key={row.feature} className="border-t border-rule/60">
              <th scope="row" className="py-3.5 px-4 sm:px-6 font-medium">
                {row.feature}
              </th>
              <td className="py-3.5 px-3 text-center">
                <Cell value={row.free} />
              </td>
              <td className="py-3.5 px-3 text-center bg-gold-soft/60">
                <Cell value={row.pro} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
