import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Lock, KeyRound, User, LogOut, Plus, Edit2, Trash2, Eye, EyeOff,
  CheckCircle2, AlertCircle, FileText, BarChart3, Settings2,
  Search, ExternalLink, RefreshCw, Download, ImageIcon,
  Link2, Upload, X, Save, Globe, Tag, Check, ShieldCheck, Mail, ArrowLeft,
  Clock, Hash, AlignLeft, Bold, Italic, List, Heading2,
  Underline as UnderlineIcon, Code, Quote, Undo2, Redo2,
  Strikethrough, AlignCenter, AlignRight, ListOrdered,
  Minus, Sparkles, Star, MessageSquare, MessageCircle, Edit3
} from "lucide-react";
import {
  getAllPosts, savePost, deletePost, uploadCoverImage, seedDefaults,
  setFeaturedPost, toggleTopHighlight
} from "../data/blogRegistry";
import type { BlogPost } from "../data/blogRegistry";
import { categories as siteToolCategories } from "../data/toolRegistry";
import {
  getAllSeoEntries, saveSeoEntry, type SeoMetadataEntry
} from "../data/seoRegistry";
import {
  verifyAdminLogin,
  updateAdminPassword,
  requestAdminPasswordReset,
  verifyAdminPasswordResetOtp,
  completeAdminPasswordReset
} from "../data/adminAuthRegistry";
import {
  getAllAdminComments,
  adminToggleCommentVisibility,
  adminUpdateComment,
  adminDeleteComment,
  formatCommentDate,
  type BlogComment
} from "../data/commentsRegistry";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import ImageExtension from "@tiptap/extension-image";
import LinkExtension from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import CharacterCount from "@tiptap/extension-character-count";
import TextAlign from "@tiptap/extension-text-align";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import "./AdminPage.css";

const AUTH_KEY = "protoolbox_admin_auth";
const AUTH_USER_KEY = "protoolbox_admin_user";

type Tab = "posts" | "editor" | "comments" | "seo" | "settings";

export const WEBSITE_CATEGORIES = [
  "Video Tools",
  "PDF Tools",
  "Image Tools",
  "Video Processing",
  "Audio Tools",
  "Converters",
  "Subtitle Tools",
  "Creator Tools",
  "SEO Tools",
  "Productivity",
  "Tech",
];

const emptyPost = (): Partial<BlogPost> => ({
  id: "post-" + Date.now(),
  title: "",
  slug: "",
  excerpt: "",
  content: "",
  category: "Video Tools",
  tags: [],
  coverImage: "",
  coverImageAlt: "",
  status: "published",
  publishedAt: new Date().toISOString().split("T")[0],
  readTime: "3 min read",
  views: 0,
  quickAnswer: "",
  keyTakeaways: [],
  faqs: [],
  metaTitle: "",
  metaDescription: "",
  canonicalUrl: "",
  ogImage: "",
  author: {
    name: "Admin",
    role: "Content Lead",
    avatar: "",
    bio: "",
    social: { linkedin: "", twitter: "", website: "" },
  },
});

function EditorToolbar({ editor }: { editor: any }) {
  if (!editor) return null;
  const btn = (active: boolean, onClick: () => void, title: string, children: React.ReactNode) => (
    <button type="button" title={title} onClick={onClick} className={`tbar-btn ${active ? "tbar-active" : ""}`}>
      {children}
    </button>
  );
  const setLink = () => {
    const url = window.prompt("Enter URL:");
    if (url) editor.chain().focus().setLink({ href: url }).run();
  };
  const addImage = () => {
    const url = window.prompt("Enter image URL:");
    if (url) editor.chain().focus().setImage({ src: url }).run();
  };
  return (
    <div className="editor-toolbar">
      <div className="tbar-group">
        {btn(editor.isActive("bold"), () => editor.chain().focus().toggleBold().run(), "Bold", <Bold size={14} />)}
        {btn(editor.isActive("italic"), () => editor.chain().focus().toggleItalic().run(), "Italic", <Italic size={14} />)}
        {btn(editor.isActive("underline"), () => editor.chain().focus().toggleUnderline().run(), "Underline", <UnderlineIcon size={14} />)}
        {btn(editor.isActive("strike"), () => editor.chain().focus().toggleStrike().run(), "Strike", <Strikethrough size={14} />)}
        {btn(editor.isActive("highlight"), () => editor.chain().focus().toggleHighlight().run(), "Highlight", <span style={{ fontWeight: 700, fontSize: 12 }}>H</span>)}
        {btn(editor.isActive("code"), () => editor.chain().focus().toggleCode().run(), "Code", <Code size={14} />)}
      </div>
      <div className="tbar-sep" />
      <div className="tbar-group">
        {btn(editor.isActive("heading", { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "H2", <Heading2 size={14} />)}
        {btn(editor.isActive("heading", { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run(), "H3", <span style={{ fontWeight: 700, fontSize: 12 }}>H3</span>)}
        {btn(editor.isActive("bulletList"), () => editor.chain().focus().toggleBulletList().run(), "Bullet List", <List size={14} />)}
        {btn(editor.isActive("orderedList"), () => editor.chain().focus().toggleOrderedList().run(), "Ordered List", <ListOrdered size={14} />)}
        {btn(editor.isActive("blockquote"), () => editor.chain().focus().toggleBlockquote().run(), "Quote", <Quote size={14} />)}
        {btn(false, () => editor.chain().focus().setHorizontalRule().run(), "Divider", <Minus size={14} />)}
      </div>
      <div className="tbar-sep" />
      <div className="tbar-group">
        {btn(editor.isActive({ textAlign: "left" }), () => editor.chain().focus().setTextAlign("left").run(), "Left", <AlignLeft size={14} />)}
        {btn(editor.isActive({ textAlign: "center" }), () => editor.chain().focus().setTextAlign("center").run(), "Center", <AlignCenter size={14} />)}
        {btn(editor.isActive({ textAlign: "right" }), () => editor.chain().focus().setTextAlign("right").run(), "Right", <AlignRight size={14} />)}
      </div>
      <div className="tbar-sep" />
      <div className="tbar-group">
        {btn(editor.isActive("link"), setLink, "Add Link", <Link2 size={14} />)}
        {btn(false, addImage, "Add Image URL", <ImageIcon size={14} />)}
      </div>
      <div className="tbar-sep" />
      <div className="tbar-group">
        {btn(false, () => editor.chain().focus().undo().run(), "Undo", <Undo2 size={14} />)}
        {btn(false, () => editor.chain().focus().redo().run(), "Redo", <Redo2 size={14} />)}
      </div>
    </div>
  );
}

// ─── PROFESSIONAL AUTHENTICATION COMPONENT ─────────────────────────────────
function LoginPage({ onLogin }: { onLogin: () => void }) {
  const [mode, setMode] = useState<"login" | "forgot" | "otp" | "new_password">("login");
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  // 1. Submit Login (Central Firestore Verification - No dual password loophole)
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await verifyAdminLogin(username, password);
      if (res.success) {
        sessionStorage.setItem(AUTH_KEY, "true");
        sessionStorage.setItem(AUTH_USER_KEY, "authenticated");
        onLogin();
        return;
      }
      setError(res.error || "Invalid username/email or password.");
    } catch (err: any) {
      setError(err?.message || "Authentication service unavailable. Please check your internet connection.");
    } finally {
      setLoading(false);
    }
  };

  // 2. Request OTP to registered admin email
  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    setLoading(true);
    try {
      const res = await requestAdminPasswordReset(email);
      if (res.success) {
        setSuccess(res.message);
        setMode("otp");
        setCountdown(60);
      } else {
        setError(res.message);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to dispatch verification code.");
    } finally {
      setLoading(false);
    }
  };

  // 3. Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (otp.trim().length !== 6) {
      setError("Please enter the complete 6-digit verification code.");
      return;
    }

    setLoading(true);
    try {
      const res = await verifyAdminPasswordResetOtp(otp, email);
      if (res.success && res.resetToken) {
        setResetToken(res.resetToken);
        setSuccess("Code verified! Set your new password.");
        setMode("new_password");
        return;
      }
      setError(res.error || "Invalid or expired verification code.");
    } catch (err: any) {
      setError(err?.message || "Verification failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // 4. Save New Password (Updates Central Firestore - Instantly synchronizes all devices)
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await completeAdminPasswordReset(resetToken, newPassword);
      if (res.success) {
        setSuccess("Password updated successfully across all devices! Please sign in with your new password.");
        setPassword(newPassword);
        setMode("login");
      } else {
        setError(res.error || "Failed to update password.");
      }
    } catch (err: any) {
      setError(err?.message || "Error updating password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-root">
      <div className="login-card">
        <div className="login-logo" style={{ background: "transparent", border: "none", boxShadow: "none", width: "auto", height: "auto" }}>
          <img src="/ProToolBox Logo.png" alt="ProToolBox" style={{ height: "46px", width: "auto", maxWidth: "210px", objectFit: "contain" }} />
        </div>

        {/* ─── SCREEN 1: LOGIN ─── */}
        {mode === "login" && (
          <>
            <h1 className="login-heading">Admin Portal</h1>
            <p className="login-sub">Sign in to manage blog posts &amp; SEO metadata</p>

            {success && (
              <div className="login-success" style={{ background: "rgba(16,185,129,0.15)", color: "#34d399", padding: "10px 14px", borderRadius: "8px", fontSize: "0.85rem", marginBottom: "16px", display: "flex", alignItems: "center", gap: "8px" }}>
                <CheckCircle2 size={16} /> {success}
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="login-form">
              <div className="field-group">
                <label className="field-label">Username or Admin Email</label>
                <div className="field-icon-wrap">
                  <User size={15} className="field-icon" />
                  <input
                    type="text"
                    className="field-input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username or email"
                    autoComplete="username"
                    required
                  />
                </div>
              </div>

              <div className="field-group">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label className="field-label">Password</label>
                  <button
                    type="button"
                    onClick={() => { setMode("forgot"); setError(null); setSuccess(null); }}
                    style={{ background: "none", border: "none", color: "var(--adm-primary)", fontSize: "0.78rem", cursor: "pointer", padding: 0 }}
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="field-icon-wrap">
                  <KeyRound size={15} className="field-icon" />
                  <input
                    type={showPass ? "text" : "password"}
                    className="field-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password..."
                    autoComplete="current-password"
                    required
                  />
                  <button type="button" className="pass-toggle" onClick={() => setShowPass((v) => !v)}>
                    {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              {error && <div className="login-error"><AlertCircle size={14} />{error}</div>}

              <button type="submit" className="login-btn" disabled={loading}>
                {loading ? "Authenticating..." : "Sign In to Dashboard"}
              </button>
            </form>

            <div style={{ marginTop: "24px", paddingTop: "16px", borderTop: "1px solid var(--adm-border)", fontSize: "0.78rem", color: "var(--adm-text2)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span>Security Status:</span>
              <strong style={{ color: "var(--adm-text)" }}>Server-Protected Admin Portal</strong>
            </div>
          </>
        )}

        {/* ─── SCREEN 2: FORGOT PASSWORD ─── */}
        {mode === "forgot" && (
          <>
            <button
              type="button"
              onClick={() => { setMode("login"); setError(null); }}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "none", border: "none", color: "var(--adm-text2)", fontSize: "0.82rem", cursor: "pointer", marginBottom: "16px", padding: 0 }}
            >
              <ArrowLeft size={14} /> Back to Sign In
            </button>
            <h1 className="login-heading">Reset Password</h1>
            <p className="login-sub">Enter the authorized admin email to receive a 6-digit OTP verification code</p>

            <form onSubmit={handleSendOtp} className="login-form">
              <div className="field-group">
                <label className="field-label">Administrator Email</label>
                <div className="field-icon-wrap">
                  <Mail size={15} className="field-icon" />
                  <input
                    type="email"
                    className="field-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter registered admin email"
                    required
                  />
                </div>
              </div>

              {error && <div className="login-error"><AlertCircle size={14} />{error}</div>}

              <button type="submit" className="login-btn" disabled={loading}>
                {loading ? "Sending Code..." : "Send Verification OTP"}
              </button>
            </form>
          </>
        )}

        {/* ─── SCREEN 3: ENTER OTP ─── */}
        {mode === "otp" && (
          <>
            <button
              type="button"
              onClick={() => { setMode("forgot"); setError(null); }}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "none", border: "none", color: "var(--adm-text2)", fontSize: "0.82rem", cursor: "pointer", marginBottom: "16px", padding: 0 }}
            >
              <ArrowLeft size={14} /> Change Email
            </button>
            <h1 className="login-heading">Verify Code</h1>
            <p className="login-sub">Enter the 6-digit verification code sent to your registered administrator email</p>

            {success && (
              <div style={{ background: "rgba(99,102,241,0.12)", color: "#a5b4fc", padding: "10px 14px", borderRadius: "8px", fontSize: "0.82rem", marginBottom: "16px" }}>
                {success}
              </div>
            )}

            <form onSubmit={handleVerifyOtp} className="login-form">
              <div className="field-group">
                <label className="field-label">6-Digit Security Code</label>
                <input
                  type="text"
                  maxLength={6}
                  className="field-input"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="• • • • • •"
                  style={{ textAlign: "center", fontSize: "1.4rem", letterSpacing: "8px", fontWeight: 700, padding: "12px" }}
                  required
                />
              </div>

              {error && <div className="login-error"><AlertCircle size={14} />{error}</div>}

              <button type="submit" className="login-btn" disabled={loading}>
                {loading ? "Verifying..." : "Verify & Continue"}
              </button>

              <div style={{ textAlign: "center", marginTop: "12px" }}>
                {countdown > 0 ? (
                  <span style={{ fontSize: "0.78rem", color: "var(--adm-text2)" }}>Resend code in {countdown}s</span>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    style={{ background: "none", border: "none", color: "var(--adm-primary)", fontSize: "0.82rem", cursor: "pointer" }}
                  >
                    Resend Code
                  </button>
                )}
              </div>
            </form>
          </>
        )}

        {/* ─── SCREEN 4: NEW PASSWORD ─── */}
        {mode === "new_password" && (
          <>
            <h1 className="login-heading">Create New Password</h1>
            <p className="login-sub">Set a strong new password for your ProToolBox administrator account</p>

            <form onSubmit={handleResetPassword} className="login-form">
              <div className="field-group">
                <label className="field-label">New Password (min 6 characters)</label>
                <div className="field-icon-wrap">
                  <KeyRound size={15} className="field-icon" />
                  <input
                    type="password"
                    className="field-input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password..."
                    required
                  />
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">Confirm New Password</label>
                <div className="field-icon-wrap">
                  <KeyRound size={15} className="field-icon" />
                  <input
                    type="password"
                    className="field-input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password..."
                    required
                  />
                </div>
              </div>

              {error && <div className="login-error"><AlertCircle size={14} />{error}</div>}

              <button type="submit" className="login-btn" disabled={loading}>
                {loading ? "Saving Password..." : "Save Password & Sign In"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

// ─── MAIN ADMIN DASHBOARD ───────────────────────────────────────────────────
export default function AdminPage() {
  const [authed, setAuthed] = useState(() => sessionStorage.getItem(AUTH_KEY) === "true");
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("posts");
  const [editingPost, setEditingPost] = useState<Partial<BlogPost> | null>(null);
  const [coverMode, setCoverMode] = useState<"url" | "upload">("upload");
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // SEO Manager State
  const [seoEntries, setSeoEntries] = useState<SeoMetadataEntry[]>([]);
  const [seoFilter, setSeoFilter] = useState<"all" | "core" | "category" | "tool">("all");
  const [seoSearch, setSeoSearch] = useState("");
  const [editingSeo, setEditingSeo] = useState<SeoMetadataEntry | null>(null);
  const [savingSeo, setSavingSeo] = useState(false);
  const [seoToast, setSeoToast] = useState<string | null>(null);

  // Password Change in Settings
  const [currPass, setCurrPass] = useState("");
  const [newPassVal, setNewPassVal] = useState("");
  const [passChangeMsg, setPassChangeMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Comments Master CMS State
  const [commentsList, setCommentsList] = useState<BlogComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentSearch, setCommentSearch] = useState("");
  const [commentPostFilter, setCommentPostFilter] = useState("all");
  const [commentStatusFilter, setCommentStatusFilter] = useState<"all" | "active" | "hidden">("all");
  const [editingComment, setEditingComment] = useState<BlogComment | null>(null);
  const [editForm, setEditForm] = useState({ authorName: "", authorEmail: "", content: "" });
  const [commentActionLoading, setCommentActionLoading] = useState<string | null>(null);

  // Post form state
  const [form, setForm] = useState<Partial<BlogPost>>(emptyPost());
  const [tagInput, setTagInput] = useState("");
  const [imageRatioWarning, setImageRatioWarning] = useState<string | null>(null);
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [postCategoryFilter, setPostCategoryFilter] = useState("all");
  const [postSearch, setPostSearch] = useState("");

  // Inject noindex, nofollow meta tag on Admin Page for SEO privacy
  useEffect(() => {
    let robotsMeta = document.querySelector('meta[name="robots"]');
    const createdRobots = !robotsMeta;
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.setAttribute('name', 'robots');
      document.head.appendChild(robotsMeta);
    }
    const prevRobots = robotsMeta.getAttribute('content');
    robotsMeta.setAttribute('content', 'noindex, nofollow');

    let googlebotMeta = document.querySelector('meta[name="googlebot"]');
    const createdGooglebot = !googlebotMeta;
    if (!googlebotMeta) {
      googlebotMeta = document.createElement('meta');
      googlebotMeta.setAttribute('name', 'googlebot');
      document.head.appendChild(googlebotMeta);
    }
    const prevGooglebot = googlebotMeta.getAttribute('content');
    googlebotMeta.setAttribute('content', 'noindex, nofollow');

    return () => {
      if (createdRobots) {
        robotsMeta?.remove();
      } else if (prevRobots) {
        robotsMeta?.setAttribute('content', prevRobots);
      } else {
        robotsMeta?.removeAttribute('content');
      }

      if (createdGooglebot) {
        googlebotMeta?.remove();
      } else if (prevGooglebot) {
        googlebotMeta?.setAttribute('content', prevGooglebot);
      } else {
        googlebotMeta?.removeAttribute('content');
      }
    };
  }, []);

  // Collect all unique categories across website tools & existing blogs
  const allCategories = useMemo(() => {
    const set = new Set<string>(WEBSITE_CATEGORIES);
    siteToolCategories.forEach((c) => set.add(c.name));
    posts.forEach((p) => {
      if (p.category?.trim()) set.add(p.category.trim());
    });
    return Array.from(set);
  }, [posts]);

  // Filter articles by category and search
  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      const matchCat =
        postCategoryFilter === "all" ||
        p.category?.toLowerCase() === postCategoryFilter.toLowerCase();
      const matchSearch =
        !postSearch.trim() ||
        p.title.toLowerCase().includes(postSearch.toLowerCase()) ||
        p.slug.toLowerCase().includes(postSearch.toLowerCase()) ||
        (p.category && p.category.toLowerCase().includes(postSearch.toLowerCase()));
      return matchCat && matchSearch;
    });
  }, [posts, postCategoryFilter, postSearch]);

  // Toggle Featured Post (One active featured post at a time)
  const handleToggleFeatured = async (postId: string) => {
    try {
      await setFeaturedPost(postId);
      setPosts((prev) =>
        prev.map((p) => ({
          ...p,
          featured: p.id === postId,
        }))
      );
    } catch (err: any) {
      alert("Error setting featured post: " + err.message);
    }
  };

  // Toggle Top Row Highlight (Max 2)
  const handleToggleTopHighlight = async (post: BlogPost) => {
    try {
      const newVal = await toggleTopHighlight(post.id, !!post.topHighlight);
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, topHighlight: newVal } : p))
      );
    } catch (err: any) {
      alert(err.message || "Error updating highlight");
    }
  };

  const editor = useEditor({
    extensions: [
      StarterKit,
      ImageExtension,
      LinkExtension.configure({ openOnClick: false }),
      Placeholder.configure({ placeholder: "Write your article content here..." }),
      CharacterCount,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Underline,
      Highlight,
    ],
    content: "",
    onUpdate: ({ editor }) => {
      setForm((prev) => ({ ...prev, content: editor.getHTML() }));
    },
  });

  // Load Posts & SEO entries
  const loadPosts = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getAllPosts();
      setPosts(data);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSeoEntries = useCallback(async () => {
    try {
      const data = await getAllSeoEntries();
      setSeoEntries(data);
    } catch {}
  }, []);

  const loadAdminComments = useCallback(async () => {
    setCommentsLoading(true);
    try {
      const data = await getAllAdminComments();
      setCommentsList(data);
    } catch (err) {
      console.error("Failed to load comments:", err);
    } finally {
      setCommentsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authed) {
      loadPosts();
      loadSeoEntries();
      loadAdminComments();
    }
  }, [authed, loadPosts, loadSeoEntries, loadAdminComments]);

  // Comment Actions
  const handleToggleHide = async (comment: BlogComment) => {
    setCommentActionLoading(comment.id);
    try {
      const newHidden = await adminToggleCommentVisibility(comment.id, !!comment.hidden);
      setCommentsList((prev) =>
        prev.map((c) => (c.id === comment.id ? { ...c, hidden: newHidden } : c))
      );
      setSeoToast(newHidden ? "Comment hidden from public blog." : "Comment is now visible on blog.");
      setTimeout(() => setSeoToast(null), 3000);
    } catch (err) {
      console.error("Error toggling comment visibility:", err);
      alert("Failed to change comment visibility.");
    } finally {
      setCommentActionLoading(null);
    }
  };

  const handleOpenEditComment = (comment: BlogComment) => {
    setEditingComment(comment);
    setEditForm({
      authorName: comment.authorName || "",
      authorEmail: comment.authorEmail || "",
      content: comment.content || "",
    });
  };

  const handleSaveCommentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingComment) return;
    if (!editForm.authorName.trim() || !editForm.content.trim()) {
      alert("Author name and comment content are required.");
      return;
    }

    setCommentActionLoading(editingComment.id);
    try {
      await adminUpdateComment(editingComment.id, {
        authorName: editForm.authorName.trim(),
        authorEmail: editForm.authorEmail.trim(),
        content: editForm.content.trim(),
      });
      setCommentsList((prev) =>
        prev.map((c) =>
          c.id === editingComment.id
            ? {
                ...c,
                authorName: editForm.authorName.trim(),
                authorEmail: editForm.authorEmail.trim(),
                content: editForm.content.trim(),
              }
            : c
        )
      );
      setEditingComment(null);
      setSeoToast("Comment updated successfully!");
      setTimeout(() => setSeoToast(null), 3000);
    } catch (err) {
      console.error("Error updating comment:", err);
      alert("Failed to update comment.");
    } finally {
      setCommentActionLoading(null);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (
      !window.confirm(
        "Are you sure you want to permanently delete this comment? If this comment has replies, they will also be deleted."
      )
    ) {
      return;
    }

    setCommentActionLoading(commentId);
    try {
      await adminDeleteComment(commentId);
      setCommentsList((prev) =>
        prev.filter((c) => c.id !== commentId && c.parentId !== commentId)
      );
      setSeoToast("Comment permanently deleted.");
      setTimeout(() => setSeoToast(null), 3000);
    } catch (err) {
      console.error("Error deleting comment:", err);
      alert("Failed to delete comment.");
    } finally {
      setCommentActionLoading(null);
    }
  };

  const filteredComments = useMemo(() => {
    return commentsList.filter((c) => {
      if (commentPostFilter !== "all" && c.postId !== commentPostFilter) {
        return false;
      }
      if (commentStatusFilter === "active" && c.hidden) return false;
      if (commentStatusFilter === "hidden" && !c.hidden) return false;

      if (commentSearch.trim()) {
        const query = commentSearch.toLowerCase();
        const nameMatch = c.authorName?.toLowerCase().includes(query);
        const emailMatch = c.authorEmail?.toLowerCase().includes(query);
        const contentMatch = c.content?.toLowerCase().includes(query);
        const post = posts.find((p) => p.id === c.postId);
        const postMatch = post?.title.toLowerCase().includes(query);
        if (!nameMatch && !emailMatch && !contentMatch && !postMatch) return false;
      }
      return true;
    });
  }, [commentsList, commentPostFilter, commentStatusFilter, commentSearch, posts]);

  // Start Create Post
  const startCreate = () => {
    const fresh = emptyPost();
    setForm(fresh);
    setTagInput("");
    setIsCustomCategory(false);
    setEditingPost(null);
    editor?.commands.setContent("");
    setTab("editor");
  };

  // Start Edit Post
  const startEdit = (post: BlogPost) => {
    setForm({ ...post });
    setTagInput(post.tags?.join(", ") || "");
    setEditingPost(post);
    setIsCustomCategory(!WEBSITE_CATEGORIES.includes(post.category));
    editor?.commands.setContent(post.content || "");
    setTab("editor");
  };

  // Auto-generate slug from title
  const handleTitleChange = (val: string) => {
    setForm((prev) => {
      const updated = { ...prev, title: val };
      if (!editingPost) {
        updated.slug = val.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      }
      return updated;
    });
  };

  // Save Post
  const handleSavePost = async () => {
    if (!form.title || !form.slug) {
      alert("Please provide at least a title and a slug.");
      return;
    }
    setSaving(true);
    try {
      const isEditing = !!editingPost || (!!form.id && posts.some((p) => p.id === form.id));
      const tags = tagInput ? tagInput.split(",").map((t) => t.trim()).filter(Boolean) : form.tags || [];
      const postToSave: BlogPost = {
        id: form.id || "post-" + Date.now(),
        slug: form.slug!,
        title: form.title!,
        excerpt: form.excerpt || "",
        content: form.content || editor?.getHTML() || "",
        category: form.category || "Video",
        tags,
        coverImage: form.coverImage || "",
        coverImageAlt: form.coverImageAlt?.trim() || "",
        status: form.status || "published",
        publishedAt: form.publishedAt || new Date().toISOString().split("T")[0],
        updatedAt: isEditing ? new Date().toISOString() : (form.updatedAt || new Date().toISOString()),
        readTime: form.readTime || "3 min read",
        views: form.views || 0,
        featured: !!form.featured,
        topHighlight: !!form.topHighlight,
        quickAnswer: form.quickAnswer?.trim() || "",
        keyTakeaways: (form.keyTakeaways && form.keyTakeaways.length > 0) ? form.keyTakeaways.map(t => t.trim()).filter(Boolean) : [],
        faqs: (form.faqs && form.faqs.length > 0) ? form.faqs.filter(f => f.question?.trim() && f.answer?.trim()) : [],
        metaTitle: form.metaTitle || "",
        metaDescription: form.metaDescription || "",
        canonicalUrl: form.canonicalUrl || "",
        ogImage: form.ogImage || "",
        author: {
          name: form.author?.name?.trim() || "Admin",
          role: (form.author?.role?.trim() || "Content Lead").slice(0, 60),
          avatar: form.author?.avatar?.trim() || "",
          bio: (form.author?.bio?.trim() || "").slice(0, 500),
          social: {
            linkedin: form.author?.social?.linkedin?.trim() || "",
            twitter: form.author?.social?.twitter?.trim() || "",
            website: form.author?.social?.website?.trim() || "",
          },
        },
      };

      await savePost(postToSave);
      if (postToSave.featured) {
        await setFeaturedPost(postToSave.id);
      }
      await loadPosts();
      setTab("posts");
      setEditingPost(null);
    } catch (err: any) {
      alert("Error saving post: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  // Delete Post
  const handleDeletePost = async (id: string) => {
    try {
      await deletePost(id);
      await loadPosts();
      setDeleteConfirm(null);
    } catch (err: any) {
      alert("Error deleting post: " + err.message);
    }
  };

  // Upload Cover Image with Aspect Ratio Check
  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check aspect ratio (target 1200 / 630 ≈ 1.905)
    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        const ratio = img.width / img.height;
        URL.revokeObjectURL(objectUrl);
        if (ratio < 1.6 || ratio > 2.2) {
          setImageRatioWarning(
            `Image ratio is ${ratio.toFixed(2)}:1 (${img.width}x${img.height}px). Recommended size is 1200x630 px (1.91:1) for optimal uncropped card display.`
          );
        } else {
          setImageRatioWarning(null);
        }
      };
      img.src = objectUrl;

      const dataUrl = await uploadCoverImage(file, form.id || "temp");
      setForm((prev) => ({ ...prev, coverImage: dataUrl }));
    } catch (err: any) {
      alert("Image conversion failed: " + err.message);
    }
  };

  // Save SEO Entry
  const handleSaveSeo = async () => {
    if (!editingSeo) return;
    setSavingSeo(true);
    try {
      await saveSeoEntry(editingSeo);
      setSeoEntries((prev) =>
        prev.map((item) => (item.id === editingSeo.id ? { ...editingSeo, updatedAt: new Date().toISOString() } : item))
      );
      setSeoToast(`Saved meta tags for "${editingSeo.name}"!`);
      setTimeout(() => setSeoToast(null), 3000);
      setEditingSeo(null);
    } catch (err: any) {
      alert("Failed to save SEO: " + err.message);
    } finally {
      setSavingSeo(false);
    }
  };

  // Handle Password Change in Settings (Centralized in Firestore)
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassChangeMsg(null);
    if (!currPass || newPassVal.length < 6) {
      setPassChangeMsg({ type: "error", text: "New password must be at least 6 characters long." });
      return;
    }

    try {
      const res = await updateAdminPassword(currPass, newPassVal);
      if (res.success) {
        setPassChangeMsg({ type: "success", text: "Password changed successfully across all devices!" });
        setCurrPass("");
        setNewPassVal("");
      } else {
        setPassChangeMsg({ type: "error", text: res.error || "Current password is incorrect." });
      }
    } catch (err: any) {
      setPassChangeMsg({ type: "error", text: err?.message || "Failed to update password." });
    }
  };

  // Filtered SEO list
  const filteredSeoEntries = useMemo(() => {
    return seoEntries.filter((item) => {
      const matchesType = seoFilter === "all" || item.type === seoFilter;
      const matchesSearch =
        !seoSearch.trim() ||
        item.name.toLowerCase().includes(seoSearch.toLowerCase()) ||
        item.path.toLowerCase().includes(seoSearch.toLowerCase()) ||
        item.title.toLowerCase().includes(seoSearch.toLowerCase());
      return matchesType && matchesSearch;
    });
  }, [seoEntries, seoFilter, seoSearch]);

  const handleLogout = () => {
    sessionStorage.removeItem(AUTH_KEY);
    sessionStorage.removeItem(AUTH_USER_KEY);
    setAuthed(false);
  };

  if (!authed) return <LoginPage onLogin={() => setAuthed(true)} />;

  return (
    <div className="adm-root">
      {/* ─── SIDEBAR ─── */}
      <aside className="adm-sidebar">
        <div className="adm-brand">
          <img src="/favicon.png" alt="ProToolBox" style={{ width: "24px", height: "24px", borderRadius: "6px", objectFit: "contain" }} />
          <span>ProToolBox CMS</span>
        </div>

        <nav className="adm-nav">
          <button
            className={`adm-nav-item ${tab === "posts" ? "active" : ""}`}
            onClick={() => setTab("posts")}
          >
            <FileText size={16} /> Articles
          </button>

          <button
            className={`adm-nav-item ${tab === "editor" ? "active" : ""}`}
            onClick={startCreate}
          >
            <Plus size={16} /> New Article
          </button>

          <button
            className={`adm-nav-item ${tab === "comments" ? "active" : ""}`}
            onClick={() => {
              setTab("comments");
              loadAdminComments();
            }}
            style={{ position: "relative" }}
          >
            <MessageSquare size={16} /> Comments
            {commentsList.length > 0 && (
              <span
                style={{
                  fontSize: "0.68rem",
                  background: "rgba(16,185,129,0.2)",
                  color: "#34d399",
                  padding: "1px 6px",
                  borderRadius: "99px",
                  marginLeft: "auto",
                }}
              >
                {commentsList.length}
              </span>
            )}
          </button>

          <button
            className={`adm-nav-item ${tab === "seo" ? "active" : ""}`}
            onClick={() => setTab("seo")}
            style={{ position: "relative" }}
          >
            <Globe size={16} /> SEO &amp; Meta Tags
            <span style={{ fontSize: "0.68rem", background: "rgba(99,102,241,0.2)", color: "#818cf8", padding: "1px 6px", borderRadius: "99px", marginLeft: "auto" }}>
              {seoEntries.length || 96}
            </span>
          </button>

          <button
            className={`adm-nav-item ${tab === "settings" ? "active" : ""}`}
            onClick={() => setTab("settings")}
          >
            <Settings2 size={16} /> Settings &amp; Security
          </button>
        </nav>

        <div className="adm-sidebar-footer">
          <Link to="/" className="adm-footer-link" target="_blank" rel="noreferrer">
            <ExternalLink size={14} /> View Live Site
          </Link>
          <button className="adm-footer-link" onClick={handleLogout}>
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </aside>

      {/* ─── MAIN CONTENT AREA ─── */}
      <main className="adm-main">
        {/* Toast Notification */}
        {seoToast && (
          <div style={{ position: "fixed", bottom: 24, right: 24, background: "#10b981", color: "#ffffff", padding: "12px 20px", borderRadius: 8, zIndex: 9999, boxShadow: "0 4px 15px rgba(0,0,0,0.3)", display: "flex", alignItems: "center", gap: 8, fontSize: "0.9rem", fontWeight: 600 }}>
            <CheckCircle2 size={18} /> {seoToast}
          </div>
        )}

        {/* ════ TAB 1: POSTS LIST ════ */}
        {tab === "posts" && (
          <section className="adm-section">
            <div className="adm-page-header">
              <div>
                <h1 className="adm-page-title">Articles</h1>
                <p className="adm-page-sub">Create, edit, and publish blogs for ProToolBox</p>
              </div>
              <button className="adm-btn adm-btn-primary" onClick={startCreate}>
                <Plus size={16} /> New Article
              </button>
            </div>

            <div className="adm-stats-row">
              <div className="adm-stat-card">
                <div className="adm-stat-icon" style={{ background: "rgba(99,102,241,0.15)", color: "var(--adm-primary)" }}>
                  <FileText size={20} />
                </div>
                <div>
                  <div className="adm-stat-val">{posts.length}</div>
                  <div className="adm-stat-label">Total Articles</div>
                </div>
              </div>

              <div className="adm-stat-card">
                <div className="adm-stat-icon" style={{ background: "rgba(16,185,129,0.15)", color: "var(--adm-success)" }}>
                  <CheckCircle2 size={20} />
                </div>
                <div>
                  <div className="adm-stat-val">{posts.filter((p) => p.status === "published").length}</div>
                  <div className="adm-stat-label">Published</div>
                </div>
              </div>

              <div className="adm-stat-card">
                <div className="adm-stat-icon" style={{ background: "rgba(245,158,11,0.15)", color: "var(--adm-warning)" }}>
                  <Clock size={20} />
                </div>
                <div>
                  <div className="adm-stat-val">{posts.filter((p) => p.status === "draft").length}</div>
                  <div className="adm-stat-label">Drafts</div>
                </div>
              </div>

              <div className="adm-stat-card">
                <div className="adm-stat-icon" style={{ background: "rgba(6,182,212,0.15)", color: "#06b6d4" }}>
                  <Globe size={20} />
                </div>
                <div>
                  <div className="adm-stat-val">100%</div>
                  <div className="adm-stat-label">Sitemap Auto-Sync</div>
                </div>
              </div>
            </div>

            {/* Category Filter Pills & Search */}
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 20, flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: 6, background: "var(--adm-bg2)", padding: 4, borderRadius: 8, border: "1px solid var(--adm-border)", overflowX: "auto", maxWidth: "100%" }}>
                <button
                  type="button"
                  onClick={() => setPostCategoryFilter("all")}
                  style={{
                    border: "none",
                    background: postCategoryFilter === "all" ? "var(--adm-primary)" : "transparent",
                    color: postCategoryFilter === "all" ? "#ffffff" : "var(--adm-text2)",
                    padding: "6px 14px",
                    borderRadius: 6,
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    whiteSpace: "nowrap"
                  }}
                >
                  All ({posts.length})
                </button>
                {allCategories.map((cat) => {
                  const count = posts.filter((p) => p.category?.toLowerCase() === cat.toLowerCase()).length;
                  if (count === 0 && !["Video Tools", "PDF Tools", "Image Tools", "Tech", "SEO Tools", "Productivity"].includes(cat)) return null;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setPostCategoryFilter(cat)}
                      style={{
                        border: "none",
                        background: postCategoryFilter.toLowerCase() === cat.toLowerCase() ? "var(--adm-primary)" : "transparent",
                        color: postCategoryFilter.toLowerCase() === cat.toLowerCase() ? "#ffffff" : "var(--adm-text2)",
                        padding: "6px 12px",
                        borderRadius: 6,
                        fontSize: "0.82rem",
                        fontWeight: 600,
                        cursor: "pointer",
                        whiteSpace: "nowrap"
                      }}
                    >
                      {cat} {count > 0 ? `(${count})` : ""}
                    </button>
                  );
                })}
              </div>

              <div style={{ flex: 1, minWidth: 240, position: "relative" }}>
                <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--adm-muted)" }} />
                <input
                  type="text"
                  placeholder="Search articles by title, slug or category..."
                  value={postSearch}
                  onChange={(e) => setPostSearch(e.target.value)}
                  style={{
                    width: "100%",
                    background: "var(--adm-bg2)",
                    border: "1px solid var(--adm-border)",
                    borderRadius: 8,
                    padding: "9px 12px 9px 36px",
                    color: "var(--adm-text)",
                    fontSize: "0.85rem",
                    outline: "none"
                  }}
                />
              </div>
            </div>

            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th style={{ width: 44, textAlign: "center" }}>Hero</th>
                    <th>Title &amp; URL</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Top Row</th>
                    <th>Published Date</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={7} style={{ textAlign: "center", padding: 32 }}>Loading articles...</td></tr>
                  ) : filteredPosts.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: 48, color: "var(--adm-text2)" }}>
                        {postSearch || postCategoryFilter !== "all"
                          ? "No articles matched your filter criteria."
                          : 'No articles published yet. Click "New Article" to create one.'}
                      </td>
                    </tr>
                  ) : (
                    filteredPosts.map((post) => (
                      <tr key={post.id}>
                        <td style={{ textAlign: "center" }}>
                          <button
                            type="button"
                            onClick={() => handleToggleFeatured(post.id)}
                            className="tbar-btn"
                            title={post.featured ? "Featured Hero Article (Click to change)" : "Set as Featured Hero Article"}
                            style={{ color: post.featured ? "#f59e0b" : "var(--adm-muted)", border: post.featured ? "1px solid rgba(245,158,11,0.4)" : "none", background: post.featured ? "rgba(245,158,11,0.12)" : "transparent" }}
                          >
                            <Star size={15} fill={post.featured ? "#f59e0b" : "none"} />
                          </button>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: "var(--adm-text)", marginBottom: 3, display: "flex", alignItems: "center", gap: 6 }}>
                            {post.title}
                            {post.featured && (
                              <span style={{ fontSize: "0.68rem", background: "rgba(245,158,11,0.15)", color: "#f59e0b", padding: "1px 6px", borderRadius: 4, fontWeight: 700 }}>
                                FEATURED HERO
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "0.78rem", color: "var(--adm-muted)" }}>
                            /blog/{post.slug}
                          </div>
                        </td>
                        <td>
                          <span style={{ fontSize: "0.78rem", background: "var(--adm-bg3)", padding: "3px 8px", borderRadius: 4, color: "var(--adm-text2)" }}>
                            {post.category}
                          </span>
                        </td>
                        <td>
                          <span className={`post-status-badge ${post.status === "published" ? "status-published" : "status-draft"}`}>
                            {post.status}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => handleToggleTopHighlight(post)}
                            style={{
                              background: post.topHighlight ? "rgba(20,184,166,0.14)" : "transparent",
                              border: `1px solid ${post.topHighlight ? "#14B8A6" : "var(--adm-border2)"}`,
                              color: post.topHighlight ? "#14B8A6" : "var(--adm-muted)",
                              fontSize: "0.72rem",
                              fontWeight: 650,
                              padding: "3px 8px",
                              borderRadius: 4,
                              cursor: "pointer",
                            }}
                            title="Toggle display in top row right compact cards"
                          >
                            {post.topHighlight ? "★ Highlighted" : "+ Top Row"}
                          </button>
                        </td>
                        <td style={{ fontSize: "0.85rem", color: "var(--adm-text2)" }}>
                          {post.publishedAt || "—"}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                            <Link to={`/blog/${post.slug}`} target="_blank" className="tbar-btn" title="View Article">
                              <Eye size={14} />
                            </Link>
                            <button onClick={() => startEdit(post)} className="tbar-btn" title="Edit Article">
                              <Edit2 size={14} />
                            </button>
                            <button onClick={() => setDeleteConfirm(post.id)} className="tbar-btn" title="Delete" style={{ color: "var(--adm-danger)" }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Delete Modal */}
            {deleteConfirm && (
              <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }}>
                <div style={{ background: "var(--adm-bg2)", padding: 24, borderRadius: 12, maxWidth: 380, width: "90%", border: "1px solid var(--adm-border)" }}>
                  <h3 style={{ margin: "0 0 8px" }}>Delete Article?</h3>
                  <p style={{ color: "var(--adm-text2)", fontSize: "0.88rem", marginBottom: 20 }}>
                    Are you sure you want to delete this article? This action cannot be undone.
                  </p>
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                    <button className="adm-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
                    <button className="adm-btn adm-btn-danger" onClick={() => handleDeletePost(deleteConfirm)}>Confirm Delete</button>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ════ TAB 2: ARTICLE EDITOR ════ */}
        {tab === "editor" && (
          <section className="adm-section">
            <div className="adm-page-header">
              <div>
                <h1 className="adm-page-title">{editingPost ? "Edit Article" : "Create New Article"}</h1>
                <p className="adm-page-sub">Compose with visual rich text formatting</p>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="adm-btn" onClick={() => setTab("posts")}>Cancel</button>
                <button className="adm-btn adm-btn-primary" onClick={handleSavePost} disabled={saving}>
                  <Save size={15} /> {saving ? "Saving..." : "Save Article"}
                </button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: 24, alignItems: "start" }}>
              <div>
                <div className="ed-card" style={{ marginBottom: 20 }}>
                  <div className="ed-field">
                    <label className="ed-label">Article Title</label>
                    <input
                      type="text"
                      className="ed-input"
                      value={form.title || ""}
                      onChange={(e) => handleTitleChange(e.target.value)}
                      placeholder="e.g. How to Play TeraBox Videos Online Directly"
                      style={{ fontSize: "1.1rem", fontWeight: 600 }}
                    />
                  </div>

                  <div className="ed-field">
                    <label className="ed-label">URL Slug</label>
                    <div style={{ display: "flex", alignItems: "center", background: "var(--adm-bg)", border: "1px solid var(--adm-border2)", borderRadius: 6, padding: "0 10px" }}>
                      <span style={{ fontSize: "0.85rem", color: "var(--adm-muted)" }}>/blog/</span>
                      <input
                        type="text"
                        style={{ flex: 1, background: "transparent", border: "none", color: "var(--adm-text)", padding: "10px 4px", outline: "none", fontSize: "0.85rem" }}
                        value={form.slug || ""}
                        onChange={(e) => setForm((prev) => ({ ...prev, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") }))}
                        placeholder="article-slug"
                      />
                    </div>
                  </div>

                  <div className="ed-field">
                    <label className="ed-label">Excerpt / Summary</label>
                    <textarea
                      className="ed-textarea"
                      rows={2}
                      value={form.excerpt || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, excerpt: e.target.value }))}
                      placeholder="Short 1-2 sentence preview for search & social cards..."
                    />
                  </div>

                  {/* ─── QUICK ANSWER / SUMMARY BOX (OPTIONAL) ─── */}
                  <div className="ed-field" style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--adm-border2)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <label className="ed-label" style={{ margin: 0 }}>Quick Answer / Summary Box (Optional)</label>
                      <span style={{ fontSize: "0.75rem", color: "var(--adm-muted)" }}>Highlighted box at top of article</span>
                    </div>
                    <textarea
                      className="ed-textarea"
                      rows={3}
                      value={form.quickAnswer || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, quickAnswer: e.target.value }))}
                      placeholder="Direct, concise answer or key summary shown in a highlighted box at the start of the article..."
                    />
                  </div>

                  {/* ─── FREQUENTLY ASKED QUESTIONS (FAQS) (OPTIONAL) ─── */}
                  <div className="ed-field" style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--adm-border2)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <label className="ed-label" style={{ margin: 0 }}>Frequently Asked Questions (FAQs) (Optional)</label>
                      <button
                        type="button"
                        className="adm-btn adm-btn-sm"
                        style={{ fontSize: "0.75rem", padding: "3px 8px" }}
                        onClick={() => setForm((prev) => ({
                          ...prev,
                          faqs: [...(prev.faqs || []), { question: "", answer: "" }]
                        }))}
                      >
                        + Add FAQ Question
                      </button>
                    </div>
                    <p style={{ fontSize: "0.78rem", color: "var(--adm-muted)", margin: "0 0 10px" }}>
                      Renders as an interactive accordion and automatically outputs FAQPage JSON-LD schema for Google rich snippets.
                    </p>
                    {(!form.faqs || form.faqs.length === 0) ? (
                      <p style={{ fontSize: "0.78rem", color: "var(--adm-muted)", margin: 0 }}>No FAQs added. Click "+ Add FAQ Question" to add Q&amp;A pairs.</p>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        {form.faqs.map((faq, idx) => (
                          <div key={idx} style={{ background: "var(--adm-bg)", border: "1px solid var(--adm-border2)", borderRadius: 8, padding: 12 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                              <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--adm-primary)" }}>FAQ #{idx + 1}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = (form.faqs || []).filter((_, i) => i !== idx);
                                  setForm((prev) => ({ ...prev, faqs: updated }));
                                }}
                                style={{ background: "none", border: "none", color: "#ef4444", cursor: "pointer", padding: 2 }}
                                title="Remove FAQ"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                            <input
                              type="text"
                              className="ed-input"
                              style={{ marginBottom: 8 }}
                              value={faq.question}
                              onChange={(e) => {
                                const updated = [...(form.faqs || [])];
                                updated[idx] = { ...updated[idx], question: e.target.value };
                                setForm((prev) => ({ ...prev, faqs: updated }));
                              }}
                              placeholder="Question (e.g. Can I watch TeraBox videos on mobile without app?)"
                            />
                            <textarea
                              className="ed-textarea"
                              rows={2}
                              value={faq.answer}
                              onChange={(e) => {
                                const updated = [...(form.faqs || [])];
                                updated[idx] = { ...updated[idx], answer: e.target.value };
                                setForm((prev) => ({ ...prev, faqs: updated }));
                              }}
                              placeholder="Answer..."
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* TipTap Modern Expanded Visual Editor */}
                <div className="ed-card tiptap-card-wrapper" style={{ padding: 0, overflow: "hidden", marginBottom: 24 }}>
                  <EditorToolbar editor={editor} />
                  <div className="tiptap-editor-container">
                    <EditorContent editor={editor} className="tiptap-editor-field" />
                  </div>
                  {editor && (
                    <div className="tiptap-footer-stats">
                      <span>{editor.storage.characterCount?.words() || 0} words</span>
                      <span>•</span>
                      <span>{editor.storage.characterCount?.characters() || 0} characters</span>
                    </div>
                  )}
                </div>

                {/* ─── SEARCH ENGINE OPTIMIZATION (SERP SETTINGS) ─── */}
                <div className="ed-card">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <Globe size={18} color="var(--adm-primary)" />
                    <h3 style={{ fontSize: "1rem", margin: 0, fontWeight: 700 }}>SERP &amp; SEO Meta Settings</h3>
                  </div>
                  <p style={{ fontSize: "0.82rem", color: "var(--adm-muted)", margin: "0 0 16px" }}>
                    Customize the exact title and description that appear in Google search results and social previews.
                  </p>

                  <div className="ed-field">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <label className="ed-label" style={{ margin: 0 }}>Meta Title (SERP Title)</label>
                      <span style={{ fontSize: "0.75rem", color: (form.metaTitle?.length || 0) > 60 ? "#f59e0b" : "var(--adm-muted)" }}>
                        {form.metaTitle?.length || 0} / 60 chars (Recommended: 50–60)
                      </span>
                    </div>
                    <input
                      type="text"
                      className="ed-input"
                      value={form.metaTitle || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, metaTitle: e.target.value }))}
                      placeholder={form.title ? `${form.title} | ProToolBox` : "E.g. How to Play TeraBox Videos Online Free | ProToolBox"}
                    />
                  </div>

                  <div className="ed-field">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <label className="ed-label" style={{ margin: 0 }}>Meta Description (SERP Snippet)</label>
                      <span style={{ fontSize: "0.75rem", color: (form.metaDescription?.length || 0) > 160 ? "#f59e0b" : "var(--adm-muted)" }}>
                        {form.metaDescription?.length || 0} / 160 chars (Recommended: 140–160)
                      </span>
                    </div>
                    <textarea
                      className="ed-textarea"
                      rows={3}
                      value={form.metaDescription || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, metaDescription: e.target.value }))}
                      placeholder={form.excerpt || "Enter a compelling summary that encourages clicks on Google search results..."}
                    />
                  </div>

                  {/* Google SERP Live Preview Box */}
                  <div className="serp-preview-box">
                    <div className="serp-preview-label">Google SERP Live Preview</div>
                    <div className="serp-preview-site">
                      <img src="/ProToolBox Logo.png" alt="" className="serp-preview-favicon" />
                      <span className="serp-preview-url">https://protoolbox.in › blog › {form.slug || "article-slug"}</span>
                    </div>
                    <div className="serp-preview-title">
                      {form.metaTitle || (form.title ? `${form.title} | ProToolBox` : "Article Title | ProToolBox")}
                    </div>
                    <div className="serp-preview-desc">
                      {form.metaDescription || form.excerpt || "Preview of the snippet that search engines will display underneath your title in search results."}
                    </div>
                  </div>
                </div>
              </div>

              {/* Sidebar Meta Info */}
              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                <div className="ed-card">
                  <h3 style={{ fontSize: "0.95rem", margin: "0 0 16px" }}>Publishing Settings</h3>

                  <div className="ed-field">
                    <label className="ed-label">Status</label>
                    <select
                      className="ed-input"
                      value={form.status || "published"}
                      onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value as any }))}
                    >
                      <option value="published">Published</option>
                      <option value="draft">Draft</option>
                    </select>
                  </div>

                  <div className="ed-field">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <label className="ed-label" style={{ margin: 0 }}>Category</label>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomCategory((v) => !v);
                          if (!isCustomCategory) {
                            setForm((prev) => ({ ...prev, category: "" }));
                          } else {
                            setForm((prev) => ({ ...prev, category: "Video Tools" }));
                          }
                        }}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--adm-primary)",
                          fontSize: "0.78rem",
                          cursor: "pointer",
                          padding: 0,
                          textDecoration: "underline"
                        }}
                      >
                        {isCustomCategory ? "← Choose existing category" : "+ Add Custom Category"}
                      </button>
                    </div>

                    {isCustomCategory ? (
                      <input
                        type="text"
                        className="ed-input"
                        value={form.category || ""}
                        onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                        placeholder="Type custom category (e.g. AI Tools, Design)..."
                        autoFocus
                      />
                    ) : (
                      <select
                        className="ed-input"
                        value={form.category || "Video Tools"}
                        onChange={(e) => {
                          if (e.target.value === "__NEW__") {
                            setIsCustomCategory(true);
                            setForm((prev) => ({ ...prev, category: "" }));
                          } else {
                            setForm((prev) => ({ ...prev, category: e.target.value }));
                          }
                        }}
                      >
                        {allCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                        <option value="__NEW__">+ Add Custom Category...</option>
                      </select>
                    )}
                  </div>

                  <div className="ed-field">
                    <label className="ed-label">Tags (comma separated)</label>
                    <input
                      type="text"
                      className="ed-input"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      placeholder="terabox, video, streaming"
                    />
                  </div>

                  <div className="ed-field">
                    <label className="ed-label">Read Time</label>
                    <input
                      type="text"
                      className="ed-input"
                      value={form.readTime || "4 min read"}
                      onChange={(e) => setForm((prev) => ({ ...prev, readTime: e.target.value }))}
                    />
                  </div>

                  <div className="ed-field">
                    <label className="ed-label">Publish Date</label>
                    <input
                      type="date"
                      className="ed-input"
                      value={form.publishedAt ? form.publishedAt.split("T")[0] : ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, publishedAt: e.target.value }))}
                    />
                    {form.updatedAt && (
                      <span style={{ fontSize: "0.75rem", color: "#14B8A6", marginTop: 4, display: "block" }}>
                        Last Updated: {new Date(form.updatedAt).toLocaleDateString()} {new Date(form.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>

                  {/* Author Configuration */}
                  <div className="ed-field" style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--adm-border2)" }}>
                    <label className="ed-label">Author Name</label>
                    <input
                      type="text"
                      className="ed-input"
                      value={form.author?.name || ""}
                      onChange={(e) => setForm((prev) => ({
                        ...prev,
                        author: { ...(prev.author || { role: "Content Lead", avatar: "" }), name: e.target.value }
                      }))}
                      placeholder="e.g. Bhupesh, ProToolBox Team"
                    />
                  </div>

                  <div className="ed-field">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <label className="ed-label" style={{ margin: 0 }}>Author Designation / Role</label>
                      <span style={{ fontSize: "0.75rem", color: "var(--adm-muted)" }}>Max 60 chars</span>
                    </div>
                    <input
                      type="text"
                      className="ed-input"
                      maxLength={60}
                      value={form.author?.role || ""}
                      onChange={(e) => setForm((prev) => ({
                        ...prev,
                        author: { ...(prev.author || { name: "Admin", avatar: "" }), role: e.target.value.slice(0, 60) }
                      }))}
                      placeholder="e.g. Content Lead &amp; Tech Specialist"
                    />
                  </div>

                  <div className="ed-field">
                    <label className="ed-label">Author Avatar (URL or Profile Image)</label>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{
                        width: 36,
                        height: 36,
                        borderRadius: "50%",
                        overflow: "hidden",
                        background: "linear-gradient(135deg, #14B8A6, #0284c7)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "#fff",
                        fontWeight: 700,
                        fontSize: "0.85rem",
                        flexShrink: 0,
                        border: "2px solid #14B8A6"
                      }}>
                        {form.author?.avatar ? (
                          <img
                            src={form.author.avatar}
                            alt=""
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            onError={(e) => { (e.currentTarget as HTMLElement).style.display = "none"; }}
                          />
                        ) : (
                          (form.author?.name || "A").charAt(0).toUpperCase()
                        )}
                      </div>
                      <input
                        type="text"
                        className="ed-input"
                        style={{ flex: 1 }}
                        value={form.author?.avatar || ""}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          author: { ...(prev.author || { name: "Admin", role: "Content Lead" }), avatar: e.target.value }
                        }))}
                        placeholder="https://... avatar image URL"
                      />
                    </div>
                  </div>

                  <div className="ed-field">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <label className="ed-label" style={{ margin: 0 }}>Author Bio</label>
                      <span style={{ fontSize: "0.75rem", color: (form.author?.bio?.length || 0) > 480 ? "#f59e0b" : "var(--adm-muted)" }}>
                        {form.author?.bio?.length || 0} / 500 chars
                      </span>
                    </div>
                    <textarea
                      className="ed-textarea"
                      rows={3}
                      maxLength={500}
                      value={form.author?.bio || ""}
                      onChange={(e) => setForm((prev) => ({
                        ...prev,
                        author: { ...(prev.author || { name: "Admin", role: "Content Lead", avatar: "" }), bio: e.target.value.slice(0, 500) }
                      }))}
                      placeholder="Author bio (first 200 chars shown with 'Read more' toggle on post page)..."
                    />
                  </div>

                  <div className="ed-field">
                    <label className="ed-label">Author Social Links (Optional)</label>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <input
                        type="url"
                        className="ed-input"
                        value={form.author?.social?.linkedin || ""}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          author: {
                            ...(prev.author || { name: "Admin", role: "Content Lead", avatar: "" }),
                            social: { ...(prev.author?.social || {}), linkedin: e.target.value }
                          }
                        }))}
                        placeholder="LinkedIn profile URL"
                        style={{ fontSize: "0.82rem" }}
                      />
                      <input
                        type="url"
                        className="ed-input"
                        value={form.author?.social?.twitter || ""}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          author: {
                            ...(prev.author || { name: "Admin", role: "Content Lead", avatar: "" }),
                            social: { ...(prev.author?.social || {}), twitter: e.target.value }
                          }
                        }))}
                        placeholder="Twitter / X profile URL"
                        style={{ fontSize: "0.82rem" }}
                      />
                      <input
                        type="url"
                        className="ed-input"
                        value={form.author?.social?.website || ""}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          author: {
                            ...(prev.author || { name: "Admin", role: "Content Lead", avatar: "" }),
                            social: { ...(prev.author?.social || {}), website: e.target.value }
                          }
                        }))}
                        placeholder="Website / portfolio URL"
                        style={{ fontSize: "0.82rem" }}
                      />
                    </div>
                  </div>

                  {/* Featured and Top Row Checkboxes */}
                  <div className="ed-field" style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--adm-border2)" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: "0.85rem", color: "var(--adm-text)" }}>
                      <input
                        type="checkbox"
                        checked={!!form.featured}
                        onChange={(e) => setForm((prev) => ({ ...prev, featured: e.target.checked }))}
                        style={{ width: 16, height: 16, accentColor: "#f59e0b" }}
                      />
                      <span><strong>Feature as Hero Flagship</strong> (Auto-unfeatures any other post)</span>
                    </label>
                  </div>

                  <div className="ed-field" style={{ marginTop: 8 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: "0.85rem", color: "var(--adm-text)" }}>
                      <input
                        type="checkbox"
                        checked={!!form.topHighlight}
                        onChange={(e) => setForm((prev) => ({ ...prev, topHighlight: e.target.checked }))}
                        style={{ width: 16, height: 16, accentColor: "#14B8A6" }}
                      />
                      <span><strong>Top Row Highlight</strong> (Shown beside hero, max 2)</span>
                    </label>
                  </div>
                </div>

                <div className="ed-card">
                  <h3 style={{ fontSize: "0.95rem", margin: "0 0 8px" }}>Cover Image</h3>
                  <p style={{ fontSize: "0.78rem", color: "var(--adm-muted)", margin: "0 0 12px" }}>
                    Recommended size: <strong>1200x630 px (1.91:1)</strong>. Cards render with full containment without cropping.
                  </p>

                  {imageRatioWarning && (
                    <div style={{ background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.4)", borderRadius: 6, padding: "8px 10px", fontSize: "0.78rem", color: "#d97706", marginBottom: 12 }}>
                      <AlertCircle size={14} style={{ display: "inline", verticalAlign: "middle", marginRight: 5 }} />
                      {imageRatioWarning}
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                    <button type="button" className={`cover-tab ${coverMode === "upload" ? "active" : ""}`} onClick={() => setCoverMode("upload")}>Upload File</button>
                    <button type="button" className={`cover-tab ${coverMode === "url" ? "active" : ""}`} onClick={() => setCoverMode("url")}>Image URL</button>
                  </div>

                  {coverMode === "upload" ? (
                    <label className="cover-upload-area">
                      <Upload size={22} color="var(--adm-primary)" />
                      <div>Select Image from PC</div>
                      <span>Auto-converted to lightweight WebP</span>
                      <input type="file" accept="image/*" onChange={handleImageFile} style={{ display: "none" }} />
                    </label>
                  ) : (
                    <input
                      type="url"
                      className="ed-input"
                      value={form.coverImage || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, coverImage: e.target.value }))}
                      placeholder="https://..."
                    />
                  )}

                  {form.coverImage && (
                    <img src={form.coverImage} alt="Cover Preview" className="cover-final-preview" />
                  )}

                  <div className="ed-field" style={{ marginTop: 12 }}>
                    <label className="ed-label">Featured Image Alt Text (SEO)</label>
                    <input
                      type="text"
                      className="ed-input"
                      value={form.coverImageAlt || ""}
                      onChange={(e) => setForm((prev) => ({ ...prev, coverImageAlt: e.target.value }))}
                      placeholder="Descriptive alt text for image (e.g. TeraBox player interface)"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ════ TAB: BLOG COMMENTS MASTER CMS ════ */}
        {tab === "comments" && (
          <section className="adm-section">
            <div className="adm-page-header">
              <div>
                <h1 className="adm-page-title">Blog Comments Management</h1>
                <p className="adm-page-sub">
                  Master CMS: Moderate, hide, edit or delete comments across all blog articles.
                </p>
              </div>
              <button
                className="adm-btn adm-btn-secondary"
                onClick={loadAdminComments}
                disabled={commentsLoading}
                title="Refresh comments list"
              >
                <RefreshCw size={15} className={commentsLoading ? "spin" : ""} /> Refresh
              </button>
            </div>

            {/* Quick Metrics Bar */}
            <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
              <div style={{ background: "var(--adm-bg2)", border: "1px solid var(--adm-border)", borderRadius: "var(--adm-radius-sm)", padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: "0.8rem", color: "var(--adm-text2)" }}>Total Comments:</span>
                <span style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--adm-text)" }}>{commentsList.length}</span>
              </div>
              <div style={{ background: "var(--adm-bg2)", border: "1px solid var(--adm-border)", borderRadius: "var(--adm-radius-sm)", padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: "0.8rem", color: "#34d399" }}>Active (Public):</span>
                <span style={{ fontSize: "1.1rem", fontWeight: 700, color: "#34d399" }}>
                  {commentsList.filter((c) => !c.hidden).length}
                </span>
              </div>
              <div style={{ background: "var(--adm-bg2)", border: "1px solid var(--adm-border)", borderRadius: "var(--adm-radius-sm)", padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: "0.8rem", color: "#fbbf24" }}>Hidden (Unpublished):</span>
                <span style={{ fontSize: "1.1rem", fontWeight: 700, color: "#fbbf24" }}>
                  {commentsList.filter((c) => !!c.hidden).length}
                </span>
              </div>
            </div>

            {/* Filter Pills, Post Selector & Search */}
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 20, flexWrap: "wrap" }}>
              <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 360 }}>
                <Search size={15} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--adm-muted)" }} />
                <input
                  type="text"
                  className="ed-input"
                  style={{ paddingLeft: 36, height: 38 }}
                  value={commentSearch}
                  onChange={(e) => setCommentSearch(e.target.value)}
                  placeholder="Search by author, email, or content..."
                />
              </div>

              {/* Filter by Post */}
              <div style={{ minWidth: 200, flex: "0 1 auto" }}>
                <select
                  className="ed-input"
                  style={{ height: 38 }}
                  value={commentPostFilter}
                  onChange={(e) => setCommentPostFilter(e.target.value)}
                >
                  <option value="all">All Articles ({posts.length})</option>
                  {posts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title.length > 40 ? p.title.substring(0, 40) + "..." : p.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Filter Buttons */}
              <div style={{ display: "flex", gap: 6, background: "var(--adm-bg2)", padding: 4, borderRadius: "var(--adm-radius-sm)", border: "1px solid var(--adm-border)" }}>
                <button
                  type="button"
                  className={`adm-pill-btn ${commentStatusFilter === "all" ? "active" : ""}`}
                  onClick={() => setCommentStatusFilter("all")}
                >
                  All ({commentsList.length})
                </button>
                <button
                  type="button"
                  className={`adm-pill-btn ${commentStatusFilter === "active" ? "active" : ""}`}
                  onClick={() => setCommentStatusFilter("active")}
                >
                  Active ({commentsList.filter((c) => !c.hidden).length})
                </button>
                <button
                  type="button"
                  className={`adm-pill-btn ${commentStatusFilter === "hidden" ? "active" : ""}`}
                  onClick={() => setCommentStatusFilter("hidden")}
                >
                  Hidden ({commentsList.filter((c) => !!c.hidden).length})
                </button>
              </div>
            </div>

            {/* Comments List */}
            {commentsLoading ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--adm-muted)" }}>
                <RefreshCw size={24} className="spin" style={{ margin: "0 auto 12px" }} />
                <p>Loading comments...</p>
              </div>
            ) : filteredComments.length === 0 ? (
              <div style={{ padding: "40px 20px", textAlign: "center", background: "var(--adm-bg2)", borderRadius: "var(--adm-radius)", border: "1px solid var(--adm-border)" }}>
                <MessageSquare size={32} style={{ color: "var(--adm-muted)", margin: "0 auto 10px", opacity: 0.6 }} />
                <p style={{ color: "var(--adm-text2)", fontWeight: 500, margin: 0 }}>No comments found matching your filters.</p>
              </div>
            ) : (
              <div className="adm-comments-list">
                {filteredComments.map((comment) => {
                  const post = posts.find((p) => p.id === comment.postId);
                  const isActionBusy = commentActionLoading === comment.id;

                  return (
                    <article
                      key={comment.id}
                      className={`adm-comment-card ${comment.hidden ? "is-hidden" : ""}`}
                    >
                      <div className="adm-comment-top">
                        <div className="adm-comment-user-info">
                          <div className="adm-comment-avatar">
                            {comment.authorName ? comment.authorName.charAt(0).toUpperCase() : "U"}
                          </div>
                          <div className="adm-comment-meta">
                            <span className="adm-comment-author-name">
                              {comment.authorName}
                              {comment.parentId && (
                                <span className="adm-comment-badge-reply">↳ Reply</span>
                              )}
                            </span>
                            {comment.authorEmail && (
                              <span className="adm-comment-email">{comment.authorEmail}</span>
                            )}
                          </div>
                        </div>

                        <div className="adm-comment-badges">
                          {comment.hidden ? (
                            <span className="adm-comment-badge-hidden">
                              <EyeOff size={11} /> Hidden
                            </span>
                          ) : (
                            <span className="adm-comment-badge-active">
                              <Check size={11} /> Active
                            </span>
                          )}

                          {post && (
                            <Link
                              to={`/blog/${post.slug}#comments-section`}
                              target="_blank"
                              className="adm-comment-post-link"
                              title={`View on blog: ${post.title}`}
                            >
                              <ExternalLink size={12} />
                              <span>{post.title.length > 32 ? post.title.substring(0, 32) + "..." : post.title}</span>
                            </Link>
                          )}
                        </div>
                      </div>

                      <div className="adm-comment-content">
                        {comment.content}
                      </div>

                      <div className="adm-comment-footer">
                        <span className="adm-comment-time">
                          {formatCommentDate(comment.createdAt)} ({new Date(comment.createdAt).toLocaleDateString()}) • {comment.likes || 0} Likes
                        </span>

                        <div className="adm-comment-actions">
                          {/* Hide / Unhide Toggle */}
                          <button
                            type="button"
                            className={`adm-action-btn ${comment.hidden ? "btn-unhide" : "btn-hide"}`}
                            onClick={() => handleToggleHide(comment)}
                            disabled={isActionBusy}
                            title={comment.hidden ? "Make visible on blog" : "Hide from blog"}
                          >
                            {comment.hidden ? (
                              <>
                                <Eye size={13} /> Unhide
                              </>
                            ) : (
                              <>
                                <EyeOff size={13} /> Hide
                              </>
                            )}
                          </button>

                          {/* Edit Comment */}
                          <button
                            type="button"
                            className="adm-action-btn btn-edit"
                            onClick={() => handleOpenEditComment(comment)}
                            disabled={isActionBusy}
                            title="Edit author name, email, or comment text"
                          >
                            <Edit2 size={13} /> Edit
                          </button>

                          {/* Delete Comment */}
                          <button
                            type="button"
                            className="adm-action-btn btn-delete"
                            onClick={() => handleDeleteComment(comment.id)}
                            disabled={isActionBusy}
                            title="Permanently delete comment"
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* ── EDIT COMMENT MODAL ── */}
            {editingComment && (
              <div className="adm-modal-backdrop" onClick={() => setEditingComment(null)}>
                <div className="adm-modal-card" onClick={(e) => e.stopPropagation()}>
                  <div className="adm-modal-header">
                    <h3 className="adm-modal-title">Edit Comment</h3>
                    <button
                      type="button"
                      onClick={() => setEditingComment(null)}
                      style={{ background: "none", border: "none", color: "var(--adm-muted)", cursor: "pointer" }}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <form onSubmit={handleSaveCommentEdit}>
                    <div className="adm-modal-body">
                      <div className="ed-field">
                        <label className="ed-label">Author Name</label>
                        <input
                          type="text"
                          className="ed-input"
                          value={editForm.authorName}
                          onChange={(e) => setEditForm((prev) => ({ ...prev, authorName: e.target.value }))}
                          required
                        />
                      </div>

                      <div className="ed-field">
                        <label className="ed-label">Author Email (Optional)</label>
                        <input
                          type="email"
                          className="ed-input"
                          value={editForm.authorEmail}
                          onChange={(e) => setEditForm((prev) => ({ ...prev, authorEmail: e.target.value }))}
                          placeholder="user@example.com"
                        />
                      </div>

                      <div className="ed-field">
                        <label className="ed-label">Comment Content</label>
                        <textarea
                          className="ed-input"
                          rows={4}
                          value={editForm.content}
                          onChange={(e) => setEditForm((prev) => ({ ...prev, content: e.target.value }))}
                          required
                          style={{ resize: "vertical" }}
                        />
                      </div>
                    </div>

                    <div className="adm-modal-footer">
                      <button
                        type="button"
                        className="adm-btn adm-btn-secondary"
                        onClick={() => setEditingComment(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="adm-btn adm-btn-primary"
                        disabled={commentActionLoading === editingComment.id}
                      >
                        <Save size={14} /> Save Changes
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ════ TAB 3: SEO & META TAGS MANAGER (NEW REQUEST) ════ */}
        {tab === "seo" && (
          <section className="adm-section">
            <div className="adm-page-header">
              <div>
                <h1 className="adm-page-title">SEO &amp; Meta Tags Manager</h1>
                <p className="adm-page-sub">
                  Change the Meta Title and Meta Description for <strong>any page, tool, or category</strong> on ProToolBox.
                </p>
              </div>
            </div>

            {/* Filter Pills & Search */}
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 20, flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: 6, background: "var(--adm-bg2)", padding: 4, borderRadius: 8, border: "1px solid var(--adm-border)" }}>
                {(["all", "core", "category", "tool"] as const).map((ft) => (
                  <button
                    key={ft}
                    onClick={() => setSeoFilter(ft)}
                    style={{
                      border: "none",
                      background: seoFilter === ft ? "var(--adm-primary)" : "transparent",
                      color: seoFilter === ft ? "#ffffff" : "var(--adm-text2)",
                      padding: "6px 14px",
                      borderRadius: 6,
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      textTransform: "capitalize"
                    }}
                  >
                    {ft === "all" ? "All Pages" : ft === "core" ? "Core Pages" : ft === "category" ? "Categories" : "Tools"}
                  </button>
                ))}
              </div>

              <div style={{ flex: 1, minWidth: 260, position: "relative" }}>
                <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--adm-muted)" }} />
                <input
                  type="text"
                  placeholder="Search page name, path, or title..."
                  value={seoSearch}
                  onChange={(e) => setSeoSearch(e.target.value)}
                  style={{
                    width: "100%",
                    background: "var(--adm-bg2)",
                    border: "1px solid var(--adm-border)",
                    borderRadius: 8,
                    padding: "9px 12px 9px 36px",
                    color: "var(--adm-text)",
                    fontSize: "0.85rem",
                    outline: "none"
                  }}
                />
              </div>
            </div>

            {/* Pages Table */}
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th style={{ width: "28%" }}>Page &amp; Path</th>
                    <th style={{ width: "32%" }}>Meta Title</th>
                    <th style={{ width: "30%" }}>Meta Description</th>
                    <th style={{ width: "10%", textAlign: "right" }}>Edit</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSeoEntries.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                          <span style={{ fontWeight: 600, color: "var(--adm-text)" }}>{item.name}</span>
                          <span style={{
                            fontSize: "0.68rem",
                            textTransform: "uppercase",
                            padding: "1px 6px",
                            borderRadius: 4,
                            background: item.type === "core" ? "rgba(99,102,241,0.15)" : item.type === "tool" ? "rgba(6,182,212,0.15)" : "rgba(168,85,247,0.15)",
                            color: item.type === "core" ? "#818cf8" : item.type === "tool" ? "#38bdf8" : "#c084fc"
                          }}>
                            {item.type}
                          </span>
                        </div>
                        <a href={item.path} target="_blank" rel="noreferrer" style={{ fontSize: "0.78rem", color: "#38bdf8", textDecoration: "none" }}>
                          {item.path} <ExternalLink size={10} style={{ display: "inline" }} />
                        </a>
                      </td>

                      <td>
                        <div style={{ fontSize: "0.85rem", color: "var(--adm-text)", lineHeight: 1.4, wordBreak: "break-word" }}>
                          {item.title}
                        </div>
                        <span style={{ fontSize: "0.7rem", color: item.title.length > 60 ? "#f59e0b" : "#10b981" }}>
                          {item.title.length} characters
                        </span>
                      </td>

                      <td>
                        <div style={{ fontSize: "0.82rem", color: "var(--adm-text2)", lineHeight: 1.4, maxHeight: 42, overflow: "hidden", textOverflow: "ellipsis" }}>
                          {item.description}
                        </div>
                        <span style={{ fontSize: "0.7rem", color: item.description.length > 160 ? "#f59e0b" : "#10b981" }}>
                          {item.description.length} characters
                        </span>
                      </td>

                      <td style={{ textAlign: "right" }}>
                        <button
                          onClick={() => setEditingSeo({ ...item })}
                          className="adm-btn adm-btn-primary"
                          style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                        >
                          <Edit2 size={13} /> Edit SEO
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* ─── SEO EDIT DRAWER / MODAL ─── */}
            {editingSeo && (
              <div style={{
                position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)",
                backdropFilter: "blur(4px)", zIndex: 9999, display: "flex",
                alignItems: "center", justifyContent: "center", padding: 20
              }}>
                <div style={{
                  background: "var(--adm-bg2)", width: "100%", maxWidth: 640,
                  borderRadius: 14, border: "1px solid var(--adm-border)",
                  boxShadow: "0 20px 40px rgba(0,0,0,0.5)", overflow: "hidden"
                }}>
                  <div style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    padding: "18px 24px", borderBottom: "1px solid var(--adm-border)"
                  }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: "1.1rem" }}>Edit Meta Tags — {editingSeo.name}</h3>
                      <span style={{ fontSize: "0.78rem", color: "#38bdf8" }}>https://protoolbox.in{editingSeo.path}</span>
                    </div>
                    <button
                      onClick={() => setEditingSeo(null)}
                      style={{ background: "none", border: "none", color: "var(--adm-text2)", cursor: "pointer" }}
                    >
                      <X size={20} />
                    </button>
                  </div>

                  <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16, maxHeight: "70vh", overflowY: "auto" }}>
                    {/* Title */}
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                        <label className="ed-label" style={{ fontWeight: 600 }}>Google Meta Title</label>
                        <span style={{ fontSize: "0.75rem", color: editingSeo.title.length > 60 ? "#f59e0b" : "#10b981" }}>
                          {editingSeo.title.length}/60 chars (Recommended: 50–60)
                        </span>
                      </div>
                      <input
                        type="text"
                        className="ed-input"
                        value={editingSeo.title}
                        onChange={(e) => setEditingSeo({ ...editingSeo, title: e.target.value })}
                        placeholder="Enter SEO title..."
                      />
                    </div>

                    {/* Description */}
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                        <label className="ed-label" style={{ fontWeight: 600 }}>Google Meta Description</label>
                        <span style={{ fontSize: "0.75rem", color: editingSeo.description.length > 160 ? "#f59e0b" : "#10b981" }}>
                          {editingSeo.description.length}/160 chars (Recommended: 140–160)
                        </span>
                      </div>
                      <textarea
                        className="ed-textarea"
                        rows={3}
                        value={editingSeo.description}
                        onChange={(e) => setEditingSeo({ ...editingSeo, description: e.target.value })}
                        placeholder="Enter snippet description that appears in Google Search..."
                      />
                    </div>

                    {/* Keywords */}
                    <div>
                      <label className="ed-label" style={{ fontWeight: 600 }}>Keywords (comma separated)</label>
                      <input
                        type="text"
                        className="ed-input"
                        value={editingSeo.keywords || ""}
                        onChange={(e) => setEditingSeo({ ...editingSeo, keywords: e.target.value })}
                        placeholder="video player, mp4 player, online tools"
                      />
                    </div>

                    {/* Google SERP Live Preview */}
                    <div>
                      <label className="ed-label" style={{ fontWeight: 600, marginBottom: 8, display: "block" }}>
                        Live Google Search Result Preview
                      </label>
                      <div style={{
                        background: "#ffffff", padding: "16px 18px", borderRadius: 8,
                        border: "1px solid #e2e8f0", boxShadow: "0 1px 3px rgba(0,0,0,0.05)"
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                          <span style={{
                            width: 18, height: 18, borderRadius: "50%", background: "#6366f1",
                            color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700
                          }}>P</span>
                          <span style={{ fontSize: "0.8rem", color: "#202124" }}>
                            protoolbox.in {editingSeo.path !== "/" ? `› ${editingSeo.path.replace(/^\//, "").replace(/\//g, " › ")}` : ""}
                          </span>
                        </div>
                        <div style={{ fontSize: "1.1rem", color: "#1a0dab", fontWeight: 500, margin: "2px 0 4px", lineHeight: 1.3 }}>
                          {editingSeo.title || "Page Title — ProToolBox"}
                        </div>
                        <div style={{ fontSize: "0.82rem", color: "#4d5156", lineHeight: 1.5 }}>
                          {editingSeo.description || "Enter a meta description to see how it looks on Google..."}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{
                    display: "flex", justifyContent: "flex-end", gap: 10,
                    padding: "16px 24px", borderTop: "1px solid var(--adm-border)", background: "var(--adm-bg)"
                  }}>
                    <button className="adm-btn" onClick={() => setEditingSeo(null)}>Cancel</button>
                    <button className="adm-btn adm-btn-primary" onClick={handleSaveSeo} disabled={savingSeo}>
                      <Save size={15} /> {savingSeo ? "Saving to Cloud..." : "Save Meta Tags"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ════ TAB 4: SETTINGS & SECURITY ════ */}
        {tab === "settings" && (
          <section className="adm-section">
            <div className="adm-page-header">
              <div>
                <h1 className="adm-page-title">Settings &amp; Security</h1>
                <p className="adm-page-sub">Manage administrator credentials, security alerts &amp; platform preferences</p>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20 }}>
              {/* Security Card */}
              <div className="ed-card">
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                  <ShieldCheck size={22} color="var(--adm-primary)" />
                  <h3 style={{ margin: 0, fontSize: "1rem" }}>Administrator Account</h3>
                </div>

                <div style={{ background: "var(--adm-bg)", padding: "14px 16px", borderRadius: 8, border: "1px solid var(--adm-border)", marginBottom: 16 }}>
                  <div style={{ fontSize: "0.78rem", color: "var(--adm-text2)", marginBottom: 3 }}>Administrator Access</div>
                  <div style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--adm-text)" }}>Server-Verified Admin Account</div>
                  <div style={{ fontSize: "0.75rem", color: "#10b981", marginTop: 4, display: "flex", alignItems: "center", gap: 4 }}>
                    <CheckCircle2 size={13} /> Verified for password reset OTP
                  </div>
                </div>

                <p style={{ fontSize: "0.82rem", color: "var(--adm-text2)", lineHeight: 1.5 }}>
                  Password recovery codes and security notifications are sent exclusively to the configured administrator email on the server.
                </p>
              </div>

              {/* Change Password Card */}
              <div className="ed-card">
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                  <KeyRound size={20} color="var(--adm-primary)" />
                  <h3 style={{ margin: 0, fontSize: "1rem" }}>Change Password</h3>
                </div>

                {passChangeMsg && (
                  <div style={{
                    padding: "8px 12px", borderRadius: 6, fontSize: "0.82rem", marginBottom: 12,
                    background: passChangeMsg.type === "success" ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)",
                    color: passChangeMsg.type === "success" ? "#34d399" : "#f87171"
                  }}>
                    {passChangeMsg.text}
                  </div>
                )}

                <form onSubmit={handleChangePassword} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div>
                    <label className="ed-label">Current Password</label>
                    <input
                      type="password"
                      className="ed-input"
                      value={currPass}
                      onChange={(e) => setCurrPass(e.target.value)}
                      placeholder="Current password..."
                      required
                    />
                  </div>

                  <div>
                    <label className="ed-label">New Password (min 6 chars)</label>
                    <input
                      type="password"
                      className="ed-input"
                      value={newPassVal}
                      onChange={(e) => setNewPassVal(e.target.value)}
                      placeholder="New password..."
                      required
                    />
                  </div>

                  <button type="submit" className="adm-btn adm-btn-primary" style={{ marginTop: 4 }}>
                    <Save size={14} /> Update Password
                  </button>
                </form>
              </div>

              {/* Sitemap & Database Health */}
              <div className="ed-card">
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                  <Globe size={20} color="#06b6d4" />
                  <h3 style={{ margin: 0, fontSize: "1rem" }}>SEO &amp; Sitemap Status</h3>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: "0.85rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--adm-border)", paddingBottom: 8 }}>
                    <span style={{ color: "var(--adm-text2)" }}>Sitemap Index</span>
                    <a href="/sitemap.xml" target="_blank" style={{ color: "#38bdf8", textDecoration: "none" }}>/sitemap.xml</a>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--adm-border)", paddingBottom: 8 }}>
                    <span style={{ color: "var(--adm-text2)" }}>Blog Post Sitemap</span>
                    <a href="/post-sitemap.xml" target="_blank" style={{ color: "#38bdf8", textDecoration: "none" }}>/post-sitemap.xml</a>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--adm-border)", paddingBottom: 8 }}>
                    <span style={{ color: "var(--adm-text2)" }}>Tools Sitemap</span>
                    <a href="/tool-sitemap.xml" target="_blank" style={{ color: "#38bdf8", textDecoration: "none" }}>/tool-sitemap.xml</a>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "var(--adm-text2)" }}>Robots.txt</span>
                    <a href="/robots.txt" target="_blank" style={{ color: "#38bdf8", textDecoration: "none" }}>/robots.txt</a>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
