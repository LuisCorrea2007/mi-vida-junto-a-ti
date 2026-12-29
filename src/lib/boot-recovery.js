// Early, dependency-free startup fallback. No auth, storage or automatic reload.
(() => {
  let card, timer, pending = false;
  const ready = () => document.documentElement.dataset.neBootReady === "1";
  const finish = () => {
    clearTimeout(timer);
    window.removeEventListener("error", onError, true);
    window.removeEventListener("ne:boot-ready", finish);
    card?.remove();
  };
  const show = () => {
    if (ready() || card) return;
    if (!document.body) {
      if (!pending) {
        pending = true;
        document.addEventListener("DOMContentLoaded", show, { once: true });
      }
      return;
    }
    card = document.createElement("aside");
    card.setAttribute("role", "status");
    card.style.cssText = "position:fixed;inset:auto 12px max(12px,env(safe-area-inset-bottom));z-index:99999;max-width:420px;margin:auto;padding:18px;box-sizing:border-box;border-radius:16px;background:#fff;color:#25304c;border:1px solid #d9dfeb;box-shadow:0 6px 28px #18233b30;font:1rem/1.5 system-ui,sans-serif;overflow-wrap:anywhere;max-height:calc(100svh - 24px);overflow:auto";
    const title = document.createElement("strong");
    title.textContent = "Nuestro Espacio no terminó de cargar";
    const detail = document.createElement("p");
    detail.textContent = "Puedes actualizar la aplicación sin borrar tus datos ni cerrar sesión.";
    const link = document.createElement("a");
    link.href = "/recuperar.html";
    link.textContent = "Recuperar aplicación";
    link.style.cssText = "display:block;color:#194f9b;text-decoration:underline;font-weight:600;padding:8px 0";
    card.append(title, detail, link);
    document.body.append(card);
  };
  function onError(event) {
    const target = event.target;
    if (target instanceof HTMLScriptElement && target.type === "module" && target.src) {
      const url = new URL(target.src, location.href);
      if (url.origin === location.origin && url.pathname.startsWith("/assets/")) show();
    }
  }
  window.addEventListener("error", onError, true);
  window.addEventListener("ne:boot-ready", finish, { once: true });
  timer = setTimeout(show, 15000);
})();
