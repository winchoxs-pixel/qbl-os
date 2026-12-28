# Envío por correo de QBL-OS (Amazon SES)

QBL-OS puede mandar un libro directo a un Kindle o a un PocketBook por correo.
El código ya está listo; queda apagado hasta que agregues las cuatro variables
de abajo en Vercel. Sin ellas, "Enviar a Kindle" descarga el libro y abre la
página Send to Kindle de Amazon.

## Cómo funciona

- La persona elige su lector y escribe su correo de Kindle (`nombre@kindle.com`)
  o de PocketBook (`nombre@pbsync.com`). Esa dirección queda solo en su
  navegador.
- El libro pasa por una función de Vercel (`/api/qbl/send`) que lo manda con
  Amazon SES desde `libros@quebuenlibro.com`. La función no guarda el libro.
- Solo acepta direcciones de Kindle y PocketBook, formatos de libro (EPUB, PDF,
  TXT, DOC, DOCX, RTF, HTML, FB2, MOBI, DJVU), hasta 4 MB por libro (límite de
  Vercel) y 6 envíos por hora desde un mismo lugar.
- Kobo no recibe libros por correo: la app le explica a la persona cómo
  pasarlo por cable, Dropbox o Google Drive. Boox, Apple Books y celulares
  abren el EPUB descargado.

## Pasos (los haces tú)

### 1. Cuenta de AWS
1. Crea una cuenta en https://aws.amazon.com (pide tarjeta).
2. SES cobra aproximadamente USD 0,10 por cada 1.000 correos, más el peso de
   los adjuntos. Revisa el precio vigente en la página de SES antes de seguir.

### 2. Verificar el dominio en SES
1. En la consola de AWS abre **Amazon SES** y elige una región, por ejemplo
   **US East (N. Virginia) us-east-1**. Usa siempre la misma.
2. Ve a **Configuration → Identities → Create identity → Domain** y escribe
   `quebuenlibro.com`. Deja **Easy DKIM** activado.
3. SES te muestra tres registros **CNAME**. Agrégalos donde administras el DNS
   de quebuenlibro.com (Vercel, Cloudflare o tu registrador).
4. Agrega también un registro **TXT** llamado `_dmarc` con el valor
   `v=DMARC1; p=none;` si aún no tienes uno.
5. Espera a que la identidad diga **Verified** (minutos u horas).

### 3. Salir del modo de prueba
Una cuenta nueva de SES solo manda a direcciones verificadas, y un correo de
Kindle no se puede verificar. Hay que pedir acceso de producción:
1. En SES, **Account dashboard → Request production access**.
2. Tipo de correo: **Transactional**. Sitio: la dirección de tu app.
3. Descripción sugerida: "QBL-OS es una biblioteca de libros electrónicos.
   Cuando una persona lo pide, la app manda un libro a su propia dirección de
   Kindle o PocketBook. No mandamos correos de marketing ni listas. Cada envío
   lo inicia la persona, con un límite por hora."
4. AWS suele responder en un día.

### 4. Una llave solo para enviar
1. Abre **IAM → Users → Create user**, por ejemplo `qbl-os-correo`, sin acceso
   a la consola.
2. Agrégale esta política (cambia `CUENTA` por tu número de cuenta de AWS y la
   región si elegiste otra):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["ses:SendEmail", "ses:SendRawEmail"],
      "Resource": "arn:aws:ses:us-east-1:CUENTA:identity/quebuenlibro.com"
    }
  ]
}
```

3. En el usuario, **Security credentials → Create access key → Application
   running outside AWS**. Guarda el Access key ID y el Secret access key; el
   secreto se muestra una sola vez.

### 5. Variables en Vercel
En el proyecto `qbl-os` de Vercel, **Settings → Environment Variables**,
agrega para Production y Preview:

| Variable | Valor |
| --- | --- |
| `QBL_SES_REGION` | `us-east-1` (o tu región) |
| `QBL_SES_ACCESS_KEY_ID` | el Access key ID |
| `QBL_SES_SECRET_ACCESS_KEY` | el Secret access key |
| `QBL_MAIL_FROM` | `libros@quebuenlibro.com` |

Luego vuelve a desplegar la rama para que tome las variables.

### 6. Probar
1. En tu cuenta de Amazon: **Contenido y dispositivos → Preferencias →
   Configuración de documentos personales → Lista de correos electrónicos de
   documentos personales aprobados** y agrega `libros@quebuenlibro.com`.
2. En QBL-OS elige un libro, **Descargar o enviar → Kindle**, escribe tu correo
   de Kindle y envía. Debería llegar en unos minutos.
