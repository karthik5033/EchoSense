import { redirect } from "next/navigation";

// The guided demo is split into one route per step.
export default function DemoIndex() {
  redirect("/demo/question");
}
