# QBL-OS

QBL-OS es la biblioteca y lector de libros gratuito de **Qué buen libro**.
Es una versión modificada de [Readest](https://github.com/readest/readest)
(© Bilingify LLC), y como Readest se distribuye bajo la licencia
**GNU Affero General Public License v3.0** (ver `LICENSE`).

El código fuente de QBL-OS está en https://github.com/winchoxs-pixel/qbl-os.
La app enlaza a esa dirección desde el menú de la biblioteca (**Código fuente**)
y desde **Acerca de QBL-OS**, como pide la AGPL a quien ofrece el programa por la web.

## Qué cambia respecto de Readest

Desde diciembre de 2026, este repositorio modifica Readest así:

- Nombre, título, manifiesto PWA e ícono propios de QBL-OS. Se conservan los avisos
  de copyright y licencia de Readest.
- Skins de pantalla retro propios: Fósforo verde, Fósforo ámbar, Fósforo hielo y Papel,
  con líneas de pantalla y brillo que se pueden apagar (Ajustes > Color).
- Sin analítica: PostHog solo arranca si la compilación define su propia
  `NEXT_PUBLIC_POSTHOG_KEY` y `NEXT_PUBLIC_POSTHOG_HOST`.
- Sin cuentas de Readest a la vista: el menú y la biblioteca vacía no ofrecen
  iniciar sesión, salvo que la compilación defina `NEXT_PUBLIC_QBL_ENABLE_ACCOUNTS=true`.
  Los libros y el progreso quedan en el navegador.

## Publicar la versión web en Vercel

1. En Vercel, **Add New > Project** e importa este repositorio.
2. En **Root Directory** elige `apps/readest-app`. El archivo `vercel.json` de esa carpeta
   ya define la instalación y la compilación web (`pnpm setup-vendors && pnpm build-web`).
3. Despliega. Cada rama y cada pull request reciben su propia vista previa.
4. QBL-OS vive en `https://www.quebuenlibro.com/qbl-os`. La app se compila bajo la ruta
   `/qbl-os` (`NEXT_PUBLIC_BASE_PATH` en `.env.web`), y el sitio de Qué buen libro
   (repositorio `quebuenlibro-web`) reenvía esa ruta con dos `rewrites` en su `vercel.json`
   hacia `https://qbl-os.vercel.app/qbl-os`. No hace falta tocar el DNS.
   Las direcciones propias de Vercel también responden bajo `/qbl-os`, y su raíz lleva ahí.
5. En Supabase, agrega `https://www.quebuenlibro.com/qbl-os/**` en **Redirect URLs**.
6. La versión web no instala trabajador sin conexión: Serwist no funciona con la compilación
   Turbopack que usa Vercel (igual que antes de este cambio).
