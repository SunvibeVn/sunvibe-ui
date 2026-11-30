import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OtpInput } from "./otp-input";

// Pin (design-system-foundation spec 6.4): the OTP boxes, their names, paste and Backspace.
describe("OtpInput (pin)", () => {
  it("otpInput_groupBoxesHiddenValueAndPaste", () => {
    const { container, unmount } = render(<OtpInput id="otp" name="code" label="Verification code" length={6} />);

    const group = screen.getByRole("group", { name: "Verification code" });
    const boxes = Array.from({ length: 6 }, (_, index) =>
      screen.getByRole("textbox", { name: `Digit ${index + 1} of 6` }),
    ) as HTMLInputElement[];
    boxes.forEach((box) => expect(group.contains(box)).toBe(true));
    expect(boxes[0].id).toBe("otp");

    fireEvent.paste(boxes[0], { clipboardData: { getData: () => "123456" } });

    expect(boxes.map((box) => box.value)).toEqual(["1", "2", "3", "4", "5", "6"]);
    const hidden = container.querySelector('input[type="hidden"][name="code"]') as HTMLInputElement;
    expect(hidden.value).toBe("123456");
    unmount();

    render(<OtpInput id="otp2" name="code2" label="Second code" length={4} />);
    const first = screen.getByRole("textbox", { name: "Digit 1 of 4" }) as HTMLInputElement;
    const second = screen.getByRole("textbox", { name: "Digit 2 of 4" }) as HTMLInputElement;
    fireEvent.change(first, { target: { value: "7" } });
    expect(first.value).toBe("7");

    fireEvent.keyDown(second, { key: "Backspace" });

    expect(first.value).toBe("");
    expect(document.activeElement).toBe(first);
  });
});
