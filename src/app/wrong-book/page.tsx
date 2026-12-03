import type { Metadata } from "next";
import WrongBookClient from "./wrong-book-client";

export const metadata: Metadata = {
  title: "错题本",
  description: "自动归档答错题目，滚动复习直至掌握",
};

export default function WrongBookPage() {
  return <WrongBookClient />;
}