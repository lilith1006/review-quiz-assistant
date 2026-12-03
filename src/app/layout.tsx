import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: '知识点复习助手',
    template: '%s | 知识点复习助手',
  },
  description:
    '根据你的学习材料自动联网学习，用填空/选择/判断三种题型复习知识点，自动记录错题并支持滚动复习。',
  keywords: ['复习', '知识点', '考试', '错题', '填空', '选择', '判断', '刷题'],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className={`antialiased`}>
{/* 求索之路 · 背景底图（桌面/手机分别使用 desktop-bg / ground-bg，cover 铺满） */}
        <div className="journey-map" aria-hidden="true">
        </div>
        <div className="review-shell">{children}</div>
      </body>
    </html>
  );
}