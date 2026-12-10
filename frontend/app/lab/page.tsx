import { redirect } from "next/navigation";

// The lab is split into one route per step; start at "Your data".
export default function LabIndex() {
  redirect("/lab/dataset");
}
