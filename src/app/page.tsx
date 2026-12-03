import type { Metadata } from 'next';
import QuizHome from './home-client';

export const metadata: Metadata = {
  title: '知识点复习助手',
  description: '根据你的学习材料和课堂PPT，用填空/选择/判断三种题型自动出题，自动记录错题并支持滚动复习',
};

export default function Home() {
  return <QuizHome />;
}