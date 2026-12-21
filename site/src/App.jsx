import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMarketNetwork } from "./lib/MarketNetworkContext.jsx";
import { currentHash, parseRouteFromHash } from "./lib/router.js";
import Header from "./components/Header.jsx";
import Footer from "./components/Footer.jsx";
import { LoadingBox, StateBox } from "./components/Common.jsx";
import {
  AmbientBackground,
  CursorGlow,
  PageScrollbar,
  ScrollProgress,
  readCursorGlowPreference,
  saveCursorGlowPreference,
  useInteractionEffects,
} from "./components/Effects.jsx";
import HomePage from "./pages/HomePage.jsx";
import BrowsePage from "./pages/BrowsePage.jsx";
import DetailPage from "./pages/DetailPage.jsx";
import BundlesPage from "./pages/BundlesPage.jsx";
import BundleDetailPage from "./pages/BundleDetailPage.jsx";
import AboutPage from "./pages/AboutPage.jsx";

export default function App() {
  const { status, index, error, reloadCatalog } = useMarketNetwork();
  const [route, setRoute] = useState(() => parseRouteFromHash(currentHash()));
  const [cursorGlowEnabled, setCursorGlowEnabled] = useState(readCursorGlowPreference);
  const lastPluginsHashRef = useRef("#/plugins");
  useInteractionEffects();

  const toggleCursorGlow = useCallback(() => {
    setCursorGlowEnabled((enabled) => {
      const next = !enabled;
      saveCursorGlowPreference(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!window.location.hash) {
      window.history.replaceState(null, "", "#/");
    }
    const updateRoute = () => setRoute(parseRouteFromHash(currentHash()));
    window.addEventListener("hashchange", updateRoute);
    window.addEventListener("app:hashchange", updateRoute);
    return () => {
      window.removeEventListener("hashchange", updateRoute);
      window.removeEventListener("app:hashchange", updateRoute);
    };
  }, []);

  useLayoutEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    const root = document.documentElement;
    const previousScrollBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    window.scrollTo(0, 0);
    root.style.scrollBehavior = previousScrollBehavior;
  }, [route]);

  useEffect(() => {
    if (route.name === "plugins") {
      lastPluginsHashRef.current = currentHash();
    }
  }, [route]);

  useEffect(() => {
    let title = "OlivOS 插件市场";
    if (status === "loading") title = "加载中 · OlivOS 插件市场";
    else if (status === "error") title = "加载失败 · OlivOS 插件市场";
    else if (route.name === "plugins") title = "插件 · OlivOS 插件市场";
    else if (route.name === "plugin") {
      const plugin = index && index.plugins.find((item) => item.namespace === route.ns);
      title = `${plugin ? plugin.name : route.ns} · OlivOS 插件市场`;
    } else if (route.name === "bundles") {
      title = "组合包 · OlivOS 插件市场";
    } else if (route.name === "bundle") {
      const bundle = index && index.bundles.find((item) => item.bundle_id === route.bundleId);
      title = `${bundle ? bundle.name : route.bundleId} · OlivOS 插件市场`;
    } else if (route.name === "about") {
      title = "关于 · OlivOS 插件市场";
    } else if (route.name === "notfound") title = "页面未找到 · OlivOS 插件市场";
    document.title = title;
  }, [route, status, index]);

  let content;
  if (status === "loading") {
    content = <LoadingBox />;
  } else if (status === "error") {
    content = (
      <StateBox
        title="插件市场数据加载失败"
        message={`无法读取插件市场接口：${error || "未知错误"}`}
        role="alert"
        action={
          <>
            <p className="small">请检查网络连接后重试。</p>
            <button type="button" className="btn btn-primary" onClick={reloadCatalog}>
              重试
            </button>
          </>
        }
      />
    );
  } else if (!index) {
    content = <LoadingBox />;
  } else if (route.name === "home") {
    content = <HomePage index={index} />;
  } else if (route.name === "plugins") {
    content = <BrowsePage index={index} route={route} />;
  } else if (route.name === "plugin") {
    content = (
      <DetailPage index={index} namespace={route.ns} backHash={lastPluginsHashRef.current} />
    );
  } else if (route.name === "bundles") {
    content = <BundlesPage index={index} route={route} />;
  } else if (route.name === "bundle") {
    content = <BundleDetailPage index={index} bundleId={route.bundleId} />;
  } else if (route.name === "about") {
    content = (
      <AboutPage
        index={index}
        cursorGlowEnabled={cursorGlowEnabled}
        onToggleCursorGlow={toggleCursorGlow}
      />
    );
  } else {
    content = (
      <StateBox
        title="页面未找到"
        message="请求的页面不存在。"
        action={
          <a href="#/" className="btn">
            返回主页
          </a>
        }
      />
    );
  }

  return (
    <>
      <AmbientBackground />
      <ScrollProgress />
      <PageScrollbar />
      <CursorGlow enabled={cursorGlowEnabled} />
      <a className="skip-link" href="#main">
        跳到主要内容
      </a>
      <Header route={route} />
      <main id="main" className="container" tabIndex={-1}>
        {content}
      </main>
      <Footer index={index} loadStatus={status} />
    </>
  );
}
