# Cuentas gratis de QBL-OS

Leer no pide cuenta. La cuenta, gratis, se pide al enviar un libro a un lector o al compartir. Se entra con Google o con un enlace que llega al correo.

Mientras falten los pasos de abajo, la app sigue sin cuentas: el botón de cuenta no aparece y la página de inicio de sesión lleva a la biblioteca.

## 1. Proyecto de Supabase

Por ahora las cuentas viven en el proyecto "Webs", junto a Aldia, porque las dos apps son maquetas. Cuando Aldia empiece a usarse de verdad hay que mudar QBL-OS a un proyecto propio.

QBL-OS usa solo la tabla `qbl_profiles`, ya creada (`apps/readest-app/supabase/qbl/001_cuentas.sql`). La app escribe una fila cuando alguien entra a QBL-OS; Aldia no se toca.

Lo que falta en el panel de Supabase, proyecto "Webs":

1. **Authentication > URL Configuration > Redirect URLs:** agrega `https://*-winchoxs-5656.vercel.app/**` para las vistas previas y, cuando tengas el dominio, `https://www.quebuenlibro.com/**`. No cambies el **Site URL**: es el de Aldia.
2. **Authentication > Emails:** los correos de acceso usan la plantilla del proyecto, que es la misma de Aldia. Revisa que el texto no nombre a Aldia, o que sea neutro para las dos.

Mientras compartan proyecto, quien tenga cuenta en una app puede entrar a la otra con el mismo correo, y con sesión se pueden leer las tablas generales de Aldia (monedas, productos, listas de precios).

## 2. Entrar con Google

1. Entra a Google Cloud Console con tu cuenta y crea un proyecto (por ejemplo "QBL-OS").
2. En **APIs y servicios > Pantalla de consentimiento de OAuth**, elige "Externo", pon el nombre QBL-OS, tu correo de contacto y el enlace a `/privacidad`.
3. En **Credenciales > Crear credenciales > ID de cliente de OAuth**, tipo "Aplicación web".
4. En **URI de redireccionamiento autorizados**, pega la que muestra Supabase en **Authentication > Providers > Google** (termina en `/auth/v1/callback`).
5. Copia el **ID de cliente** y el **Secreto** en esa misma pantalla de Supabase, y activa Google.

## 3. Vercel

En el proyecto `qbl-os` de Vercel, **Settings > Environment Variables**:

| Variable | Valor |
| --- | --- |
| `NEXT_PUBLIC_QBL_ENABLE_ACCOUNTS` | `true` |
| `NEXT_PUBLIC_SUPABASE_URL` | la **Project URL** de Supabase (Settings > API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | la clave **publishable** o **anon** de Supabase |

Para la vista previa del PR #5 estos valores ya están en `apps/readest-app/.env.web`, así que no hace falta ponerlos en Vercel. Al unir el PR #5, las cuentas quedan activas en la app publicada.
| `NEXT_PUBLIC_QBL_APP_URL` | la dirección final de la app |

Después, vuelve a desplegar.

## Qué guarda

Supabase guarda el correo, el nombre si entras con Google y las fechas de registro y de última entrada. La tabla `qbl_profiles` agrega la fecha en que se aceptó la privacidad y si la persona quiere novedades. Los libros, el progreso y las notas siguen solo en el navegador.

La política de privacidad está en `/privacidad`. Es un borrador: completa lo que está entre corchetes y conviene que la revise un abogado antes de abrir las cuentas.

# Estadísticas con PostHog

La app ya envía estadísticas anónimas a tu proyecto de PostHog (región US). No hay que configurar nada en Vercel: la clave pública del proyecto está en el código, como recomienda PostHog. Si algún día cambias de proyecto, pon la nueva en la variable `NEXT_PUBLIC_QBL_POSTHOG_KEY`.

Solo cuenta la app publicada, no las pruebas locales. Cada persona puede apagarlas al pie de la biblioteca ("Estadísticas anónimas").

Eventos que llegan (todos empiezan con `qbl_`):

| Evento | Qué cuenta | Datos que trae |
| --- | --- | --- |
| `qbl_book_added` | libro añadido | formato |
| `qbl_book_opened` | libro abierto en el lector | formato, páginas o scroll, si es cómic |
| `qbl_pdf_converted` | PDF convertido a EPUB | si funcionó |
| `qbl_book_downloaded` | libro descargado | formato |
| `qbl_book_sent` | envío por correo | lector, formato, resultado |
| `qbl_book_shared` | compartido | con el menú del celular o copiando el enlace |
| `qbl_skin_changed` | cambio de skin | skin |
| `qbl_reading_mode_changed` | cambio entre páginas y scroll | modo |
| `qbl_comic_mode_changed` | modo cómic | encendido o apagado |
| `qbl_account_signin_asked` | se pidió la cuenta al enviar o compartir | ninguno |
| `$pageview` | visitas | página, sin lo que va después de `?` |

No se envían títulos, texto de los libros ni correos. En PostHog, **Product analytics > New insight** permite contar cualquiera de estos eventos. Si quieres que PostHog tampoco guarde la IP, puedes activar "Discard client IP data" en la configuración del proyecto.
