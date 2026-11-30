"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { COLORS } from "@/constants/colors";
import { ChevronDown, ChevronRight } from "lucide-react";

// Mục đang được xem: khớp đúng href, trang con của href, hoặc các trang phụ khai báo trong `also`
function matches(pathname, item) {
  if (!item.href) return false;
  const targets = [item.href, ...(item.also || [])];
  return targets.some((t) => pathname === t || pathname.startsWith(t + "/"));
}

/**
 * Sidebar nhận danh sách menu `nav` của khu vực (vai trò) hiện tại — xem src/config/portals.js
 * Nhóm menu chứa trang đang xem tự mở; các nhóm khác mở khi người dùng bấm vào.
 */
function Sidebar({ nav = [], isOpen: mobileOpen = false, onNavigate, badges = {} }) {
  const pathname = usePathname() || "";
  const [openMenus, setOpenMenus] = useState([]);

  // Tự mở nhóm menu chứa trang đang xem
  useEffect(() => {
    const active = nav.filter((g) => g.children?.some((c) => matches(pathname, c))).map((g) => g.key);
    if (active.length) setOpenMenus((prev) => [...new Set([...prev, ...active])]);
  }, [pathname, nav]);

  const toggleMenu = (key) => {
    setOpenMenus((previous) =>
      previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key]
    );
  };

  const itemBase = {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    minHeight: 41,
    padding: "8px 12px",
    borderRadius: 5.7,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 500,
    lineHeight: 1.35,
    boxSizing: "border-box",
    textDecoration: "none",
  };

  // Render badge số lượng
  const renderBadge = (count) => {
    if (!count || count <= 0) return null;
    return (
      <span
        style={{
          background: "#EA4335",
          color: "#fff",
          fontSize: 10,
          fontWeight: 700,
          lineHeight: 1,
          padding: "2px 5px",
          borderRadius: 999,
          minWidth: 16,
          textAlign: "center",
          flexShrink: 0,
          boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
        }}
      >
        {count > 99 ? "99+" : count}
      </span>
    );
  };

  return (
    <nav
      className={`app-sidebar${mobileOpen ? " is-open" : ""}`}
      aria-label="Menu chức năng"
      style={{
        background: "#fff",
        borderRadius: 8,
        boxShadow: "0 1px 9px -3px rgba(0,0,0,0.05)",
        overflowY: "auto",
        overflowX: "hidden",
        padding: "9px",
        boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
        {nav.map((item) => {
          const hasChildren = !!item.children;
          const childActive = hasChildren && item.children.some((c) => matches(pathname, c));
          const isOpen = openMenus.includes(item.key);
          const isActiveParent = matches(pathname, item) || childActive;

          const badgeCount = badges[item.key] || 0;

          const content = (
            <div
              style={{
                ...itemBase,
                color: isActiveParent ? COLORS.sidebarActiveText : COLORS.sidebarText,
                background: isActiveParent ? COLORS.sidebarActiveBg : "transparent",
              }}
            >
              <img src={item.iconSrc} alt="" style={{ width: 24, height: 24, objectFit: "contain", flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>{item.label}</span>
              {renderBadge(badgeCount)}
              {hasChildren &&
                (isOpen ? (
                  <ChevronDown size={14} color="#777" style={{ flexShrink: 0 }} />
                ) : (
                  <ChevronRight size={14} color="#777" style={{ flexShrink: 0 }} />
                ))}
            </div>
          );

          return (
            <div key={item.key} style={{ width: "100%" }}>
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleMenu(item.key)}
                  aria-expanded={isOpen}
                  style={{ all: "unset", display: "block", width: "100%", boxSizing: "border-box", cursor: "pointer", borderRadius: 5.7 }}
                  className="sidebar-group-btn"
                >
                  {content}
                </button>
              ) : (
                <Link href={item.href || "#"} style={{ textDecoration: "none", display: "block", width: "100%" }} onClick={onNavigate}>
                  {content}
                </Link>
              )}

              {hasChildren && isOpen && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    width: "100%",
                    boxSizing: "border-box",
                    background: "#F6F8FD",
                    borderRadius: 5.7,
                    padding: "4px 0",
                    marginTop: 2,
                  }}
                >
                  {item.children.map((child) => {
                    const isActive = matches(pathname, child);
                    const childBadgeCount = badges[child.key] || 0;
                    return (
                      <Link
                        key={child.key}
                        href={child.href || "#"}
                        onClick={onNavigate}
                        aria-current={isActive ? "page" : undefined}
                        style={{
                          ...itemBase,
                          width: "100%",
                          minHeight: 36,
                          padding: "7px 12px 7px 43px",
                          color: isActive ? COLORS.sidebarActiveText : "#444",
                          background: "transparent",
                          fontWeight: isActive ? 600 : 400,
                          borderRadius: 0,
                          textDecoration: "none",
                        }}
                      >
                        <span style={{ flex: 1, minWidth: 0 }}>{child.label}</span>
                        {renderBadge(childBadgeCount)}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );
}

export default Sidebar;
