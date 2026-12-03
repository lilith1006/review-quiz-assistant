import type { Metadata } from "next";
import ReviewClient from "./review-client";

export const metadata: Metadata = {
  title: "开始复习",
  description: "三种题型滚动复习知识点，答错自动进入错题库",
};

// Next 15+ 中 searchParams 是 Promise，必须 async + await 后传给客户端
export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; kp?: string; count?: string }>;
}) {
  const sp = await searchParams;
  return <ReviewClient searchParams={sp} />;
}