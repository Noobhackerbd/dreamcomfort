import { TeamAdmin } from "./TeamAdmin";

export const dynamic = "force-dynamic";

export default function TeamPage() {
  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold mb-1">Team</h1>
      <p className="text-sm dc-muted mb-5">ম্যানেজার যোগ করুন, বন্ধ করুন, আর কে কোন অর্ডারে কী করেছে দেখুন। ম্যানেজার শুধু অর্ডারের কাজ পায়।</p>
      <TeamAdmin />
    </div>
  );
}
