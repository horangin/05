"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { authApi } from "@/features/auth/api";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { navigation } from "@/lib/navigation";

const LINKS = [
  { href: "/dashboard", label: "대시보드" },
  { href: "/today", label: "할 일" },
  { href: "/weeks", label: "주간 계획" },
  { href: "/goals", label: "1년 목표" },
];

function UserMenu() {
  const client = useQueryClient();
  const { data: user } = useCurrentUser();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!user) return null;

  const logout = async () => {
    setPending(true);
    setFailed(false);
    let ok = false;
    try {
      ok = await authApi.logout();
    } catch {
      ok = false;
    }
    if (!ok) {
      setPending(false);
      setFailed(true);
      return;
    }
    // Drop every cached query so no data of the previous user survives until the page unloads.
    client.clear();
    navigation.assign("/login");
  };

  return (
    <div className="nav__user">
      {/* Plain <img>: the avatar is an external GitHub URL and next/image would need images.remotePatterns. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={user.avatarUrl} alt={user.username} width={24} height={24} referrerPolicy="no-referrer" />
      <span>{user.username}</span>
      <button type="button" className="btn btn--small" onClick={logout} disabled={pending}>
        로그아웃
      </button>
      {failed && (
        <span role="alert" className="muted">
          로그아웃하지 못했습니다. 다시 시도해 주세요.
        </span>
      )}
    </div>
  );
}

export function Nav() {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  // Before login only the brand is shown.
  const onLogin = pathname === "/login";

  return (
    <aside className={onLogin ? "nav nav--bare" : "nav"}>
      <Link href="/" className="nav__brand">
        목표 플래너
      </Link>
      {!onLogin && (
        <>
          <nav aria-label="주요 메뉴">
            <ul className="nav__links">
              {LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} aria-current={isActive(link.href) ? "page" : undefined}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <UserMenu />
        </>
      )}
    </aside>
  );
}
