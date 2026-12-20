"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Check, ChevronDown, CircleAlert, Film, LoaderCircle, MonitorPlay } from "lucide-react";
import { playbackHost } from "../lib/player-address";
import type { InitialSetupState } from "../lib/setup-state";
import { Pan115QrConnect } from "./pan115-qr-connect";
import styles from "./setup-portal.module.css";

type Step = 1 | 2 | 3;

export function SetupPortal({ initial }: { initial: InitialSetupState }) {
  const [state, setState] = useState(initial);
  const [step, setStep] = useState<Step>(initial.initialized ? 3 : initial.configured ? 2 : 1);
  const [host, setHost] = useState(initial.embyHost);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [loginRequired, setLoginRequired] = useState(false);

  useEffect(() => {
    setHost(playbackHost(initial, window.location.hostname));
  }, [initial]);

  function navigate(next: Step) {
    setError("");
    setStep(next);
  }

  async function submit(data: Record<string, unknown>) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (response.status === 401) setLoginRequired(true);
      if (typeof result.configured === "boolean") setState(result);
      if (!response.ok) {
        setError(result.error || "保存失败，请重试。");
        return;
      }
      if (data.skip) {
        window.location.assign("/");
        return;
      }
      navigate(result.initialized ? 3 : 2);
    } catch {
      setError("未收到服务响应，请检查连接后重试。");
    } finally {
      setPending(false);
    }
  }

  function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(Object.fromEntries(new FormData(event.currentTarget)));
  }

  const steps = ["账号与模型", "连接 115", "添加设备"];
  const check = () => void submit({ finish: true });
  return (
    <main className={styles.page}>
      <div className={styles.content}>
        <header className={styles.header}>
          <span className={styles.brand}><Film size={20} aria-hidden /> KK VidHub Scout</span>
          <span>初始设置</span>
        </header>
        <ol className={styles.steps} aria-label="设置进度">
          {steps.map((label, index) => (
            <li key={label} aria-current={step === index + 1 ? "step" : undefined}>
              <span>{step > index + 1 ? <Check size={14} aria-hidden /> : index + 1}</span>{label}
            </li>
          ))}
        </ol>

        <section className={styles.panel} aria-busy={pending}>
          {step === 1 ? (
            <form onSubmit={saveAccount} className={styles.stack}>
              <div>
                <h1>{state.passwordSet ? "检查模型配置" : "创建播放账号"}</h1>
                <p>{state.passwordSet
                  ? "如需更改登录密码，请进入巡影设置。"
                  : "用这组账号和密码在 VidHub 登录 Emby。管理页也使用这个密码。"}</p>
              </div>
              <label>Emby 用户名
                <input name="username" autoComplete="username" defaultValue={state.username}
                  readOnly={state.passwordSet} required minLength={2} maxLength={32} placeholder="2–32 位" />
              </label>
              {!state.passwordSet && (
                <label>登录密码
                  <input name="password" type="password" autoComplete="new-password"
                    required minLength={6} maxLength={256} placeholder="至少 6 位" />
                </label>
              )}
              <label>模型 API Key
                <input name="deepseekApiKey" type="password" autoComplete="off" required={!state.hasLlmKey}
                  maxLength={4096} placeholder={state.hasLlmKey ? "已保存，留空保留" : "粘贴你的 API Key"} />
              </label>
              <div className={styles.model}>
                <p>默认使用 DeepSeek。搜索和匹配可能产生模型费用。</p>
                <details>
                  <summary>接口地址和模型名 <ChevronDown size={16} aria-hidden /></summary>
                  <label>接口地址
                    <input name="llmBaseUrl" type="url" required maxLength={1024} defaultValue={state.llmBaseUrl} />
                  </label>
                  <label>模型名
                    <input name="llmModelId" required maxLength={256} defaultValue={state.llmModelId} />
                  </label>
                  <p>使用其他兼容接口时，请同时填写对应的密钥。</p>
                </details>
              </div>
              <button className={styles.primary} type="submit" disabled={pending}>
                {pending ? "正在保存…" : "保存并继续"} <ArrowRight size={17} aria-hidden />
              </button>
            </form>
          ) : step === 2 ? (
            <div className={styles.stack}>
              <div>
                <h1>连接 115 网盘</h1>
                <p>用 115 手机客户端扫码。授权后，巡影会在网盘中准备电影和剧集目录。跳过这一步，VidHub 暂时只能浏览已有片库，无法在线找片或查看获取进度。</p>
              </div>
              {state.drive === "ready" ? <p>115 已连接，电影和剧集目录已记录。</p> : (
                <>
                  {state.drive === "reauthorize" && <p>原授权已失效，请重新扫码。</p>}
                  {state.drive === "directories" ? <p>已收到授权。点击下方按钮重试目录初始化，无需重复扫码。</p>
                    : <Pan115QrConnect onConnected={check} />}
                </>
              )}
              <button className={styles.primary} type="button" disabled={pending} onClick={check}>
                {pending ? <><LoaderCircle size={16} className="spin" aria-hidden />正在检查…</> : "检查连接并继续"}
              </button>
              <div className={styles.actions}>
                <button type="button" disabled={pending} onClick={() => navigate(1)}>上一步</button>
                <button type="button" disabled={pending} onClick={() => void submit({ skip: true })}>稍后连接</button>
              </div>
            </div>
          ) : (
            <div className={styles.stack}>
              <div>
                <h1>在 VidHub 添加 Emby</h1>
                <p>{state.localOnly
                  ? "当前播放接口只允许本机连接。要用手机播放，请先把 EMBY_BIND 改为服务器的局域网地址，再重建容器。"
                  : "已保存模型配置和 115 目录。请让播放设备与服务器接入同一局域网。"}</p>
              </div>
              <div className={styles.connection}>
                <MonitorPlay size={24} aria-hidden />
                <dl>
                  <dt>服务器</dt><dd>{host || "电脑或 NAS 的局域网 IP"}</dd>
                  <dt>协议</dt><dd>HTTP</dd>
                  <dt>端口</dt><dd>{state.embyPort}</dd>
                  <dt>用户名</dt><dd>{state.username}</dd>
                  <dt>密码</dt><dd>第一步设置的登录密码</dd>
                </dl>
              </div>
              {host ? <p>完整地址 <code>http://{host}:{state.embyPort}</code></p> : (
                <p>手机上请填写服务器的局域网地址。127.0.0.1 只指向手机自身。</p>
              )}
              <details>
                <summary>在哪里查看服务器地址？<ChevronDown size={16} aria-hidden /></summary>
                <p>Mac 可在系统设置的网络详情查看 IP。NAS 可在网络设置或路由器的设备列表查看。也可在 .env 填写 EMBY_HOST 后重建容器。</p>
              </details>
              <a className={styles.primary} href="/">进入巡影 <ArrowRight size={17} aria-hidden /></a>
              <div className={styles.actions}>
                <button type="button" onClick={() => navigate(1)}>模型配置</button>
                <a href="/settings">网盘设置</a>
              </div>
            </div>
          )}
          {error && <div className={styles.error} role="alert"><CircleAlert size={16} aria-hidden />
            <span>{error} {loginRequired && <a href="/login">去登录</a>}</span></div>}
        </section>
        <footer>巡影 · 个人媒体库</footer>
      </div>
    </main>
  );
}
