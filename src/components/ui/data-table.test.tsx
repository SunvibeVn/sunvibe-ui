import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTable, type DataTableColumn } from "./data-table";

type Row = { code: string; owner: string };

// Each key differs from its header, so a cell labelled by its key is told apart from one labelled by its header.
const COLUMNS: DataTableColumn<Row>[] = [
  { key: "code", header: "Lead code", cell: (row) => row.code },
  { key: "owner", header: "Owner name", cell: (row) => row.owner },
];

// Pin (design-system-foundation spec 6.4): the table's name, headers and the phone labels of its cells.
describe("DataTable (pin)", () => {
  it("dataTable_captionHeadersAndCellLabels", () => {
    render(
      <DataTable
        columns={COLUMNS}
        rows={[
          { code: "LD-1", owner: "Lan" },
          { code: "LD-2", owner: "Minh" },
        ]}
        rowKey={(row) => row.code}
        caption="Leads"
      />,
    );

    const table = screen.getByRole("table");
    expect(table.querySelector("caption")?.textContent).toBe("Leads");
    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Lead code",
      "Owner name",
    ]);
    const cells = screen.getAllByRole("cell");
    expect(cells.map((cell) => [cell.textContent, cell.getAttribute("data-label")])).toEqual([
      ["LD-1", "Lead code"],
      ["Lan", "Owner name"],
      ["LD-2", "Lead code"],
      ["Minh", "Owner name"],
    ]);
  });
});
