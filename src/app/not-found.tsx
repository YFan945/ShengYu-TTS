import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <div className="route-fallback">
      <Compass size={28} />
      <strong>页面不存在</strong>
      <span>你访问的页面不存在或已被移动。</span>
      <Link className="button primary" href="/">回到创作台</Link>
    </div>
  );
}
