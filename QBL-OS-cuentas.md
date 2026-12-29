# Cuentas gratis de QBL-OS

Leer no pide cuenta. La cuenta, gratis, se pide al enviar un libro a un lector o al compartir. Se entra con correo y clave, sin Google ni otras cuentas. La sesión queda abierta en el equipo hasta que la persona la cierre, así que no hay que entrar cada vez.

Mientras falten los pasos de abajo, la app sigue sin cuentas: el botón de cuenta no aparece y la página de inicio de sesión lleva a la biblioteca.

## 1. Proyecto de Supabase

Por ahora las cuentas viven en el proyecto "Webs", junto a Aldia, porque las dos apps son maquetas. Cuando Aldia empiece a usarse de verdad hay que mudar QBL-OS a un proyecto propio.

QBL-OS usa solo la tabla `qbl_profiles`, ya creada (`apps/readest-app/supabase/qbl/001_cuentas.sql`). La app escribe una fila cuando alguien entra a QBL-OS; Aldia no se toca.

Lo que falta en el panel de Supabase, proyecto "Webs":

1. **Authentication > URL Configuration > Redirect URLs:** `https://*-winchoxs-5656.vercel.app/**` ya está agregada (27 de diciembre de 2026) para las vistas previas. Cuando tengas el dominio, agrega `https://www.quebuenlibro.com/**`. No cambies el **Site URL**: es el de Aldia.
2. **Authentication > Emails:** los correos de acceso usan la plantilla del proyecto, que es la misma de Aldia. Revisa que el texto no nombre a Aldia, o que sea neutro para las dos.

Mientras compartan proyecto, quien tenga cuenta en una app puede entrar a la otra con el mismo correo, y con sesión se pueden leer las tablas generales de Aldia (monedas, productos, listas de precios).

## 2. Correo y clave

No hace falta configurar nada más: "Webs" ya tiene activo el ingreso con correo, que es el que usa Aldia.

- Al registrarse, Supabase manda un correo para confirmar la dirección (si la confirmación está activa en **Authentication > Sign In / Providers > Email**). El enlace vuelve a QBL-OS gracias a la dirección permitida del paso 1.
- "¿Olvidaste tu contraseña?" manda un enlace que abre la pantalla para poner una clave nueva.
- La sesión se guarda en el navegador y se renueva sola. Se cierra solo con "Cerrar sesión" o al borrar los datos del navegador.

Entrar con Face ID o la huella (llaves de acceso) queda para una etapa posterior.

## 2b. Correos de cuenta con Brevo

«Webs» no tiene remitente propio: el de Supabase solo envía a miembros de la organización y pocos por hora. Con Brevo (gratis hasta 300 correos al día) llegan a cualquiera. Como «Webs» es compartido, este remitente también envía los correos de Aldia.

1. Crea una cuenta gratis en Brevo.
2. En **Remitentes, dominios e IP dedicadas > Dominios**, agrega `quebuenlibro.com` y copia los registros DNS que te da Brevo en donde administras el dominio. Espera a que Brevo lo marque como autenticado. Sin esto, los correos suelen caer en spam.
3. En **SMTP y API > SMTP**, anota el servidor (`smtp-relay.brevo.com`, puerto `587`) y el usuario SMTP, y crea una **clave SMTP**.
4. En Supabase, proyecto «Webs», **Authentication > Emails > SMTP Settings**: activa **Enable custom SMTP** y llena el correo remitente (por ejemplo `cuentas@quebuenlibro.com`), el nombre del remitente, el servidor, el puerto, el usuario SMTP y la clave SMTP. Guarda.
5. Supabase limita los correos por hora en **Authentication > Rate Limits**; con Brevo puedes subirlo si hace falta.

## 3. Vercel

En el proyecto `qbl-os` de Vercel, **Settings > Environment Variables**:

| Variable | Valor |
| --- | --- |
| `NEXT_PUBLIC_QBL_ENABLE_ACCOUNTS` | `true` |
| `NEXT_PUBLIC_SUPABASE_URL` | la **Project URL** de Supabase (Settings > API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | la clave **publishable** o **anon** de Supabase |

| `NEXT_PUBLIC_QBL_APP_URL` | la dirección final de la app |

Para la vista previa del PR #5 los tres primeros ya están en `apps/readest-app/.env.web`, así que no hace falta ponerlos en Vercel. Al unir el PR #5, las cuentas quedan activas en la app publicada. Si cambias algo en Vercel, vuelve a desplegar.

## Qué guarda

Supabase guarda el correo, la clave cifrada y las fechas de registro y de última entrada. La tabla `qbl_profiles` agrega la fecha en que se aceptó la privacidad y si la persona quiere novedades. Los libros, el progreso y las notas siguen solo en el navegador.

La política de privacidad y los términos de uso están en el sitio de Qué buen libro (`https://www.quebuenlibro.com/privacidad` y `/terminos`, repositorio `quebuenlibro-web`). La app enlaza ahí, y sus direcciones viejas `/qbl-os/privacidad` y `/qbl-os/terminos` redirigen. Conviene que un abogado los revise.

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
