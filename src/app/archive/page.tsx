import { Archive } from "lucide-react";
import ArchiveClient from "./archive-client";

export const metadata = {
  title: "归档小结 - 知识点复习助手",
};

export default function ArchivePage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <header className="mb-8 text-center">
        <h1 className="text-3xl font-bold tracking-tight flex items-center justify-center gap-2">
          <Archive className="h-7 w-7" /> 归档小结
        </h1>
        <p className="mt-2 text-muted-foreground">
          每一次复习完成后的练习报告都会归档在这里：正确率、掌握情况与复习建议
        </p>
      </header>
      <ArchiveClient />
    </div>
  );
}