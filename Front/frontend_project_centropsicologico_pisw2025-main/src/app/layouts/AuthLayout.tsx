import { Outlet } from "react-router";
import "@/features/auth/pages/LoginPage.css";

export const AuthLayout = () => {
  return (
    <main className="senses-login min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
      <div className="senses-login-art hidden lg:grid" aria-hidden="true">
        <img
          src="/senses-landing-wellbeing.webp"
          alt=""
          width={527}
          height={474}
        />
      </div>

      <section className="flex min-h-dvh min-w-0 items-center justify-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-[400px]">
          <img
            className="mb-9 h-auto w-44 sm:mb-10 sm:w-52"
            src="/senses-landing-logo.png"
            alt="Senses Psicólogos"
            width={865}
            height={288}
          />
          <Outlet />
        </div>
      </section>
    </main>
  );
};
