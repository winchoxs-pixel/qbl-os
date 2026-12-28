import type { Metadata } from 'next';
import { withBasePath } from '@/utils/basePath';

export const metadata: Metadata = {
  title: 'Privacidad · QBL-OS',
  description: 'Qué datos guarda QBL-OS, para qué y cómo pedir que se borren.',
};

// QBL-OS: the privacy policy, in Spanish, for the free library app. A draft:
// the parts in [brackets] are for the owner to fill in, and a lawyer should
// read it before accounts go live.
const sections: { title: string; body: string[] }[] = [
  {
    title: 'Quiénes somos',
    body: [
      'QBL-OS es la biblioteca y lector gratis de Qué buen libro. El responsable de tus datos es [nombre o razón social], con domicilio en [ciudad, Chile]. Puedes escribirnos a [correo de contacto].',
    ],
  },
  {
    title: 'Puedes leer sin cuenta',
    body: [
      'Para añadir y leer libros no necesitas cuenta. Tus libros, tu progreso, tus notas y tus ajustes se guardan solo en este navegador. No los subimos a ningún servidor.',
    ],
  },
  {
    title: 'Qué guardamos si creas una cuenta',
    body: [
      'La cuenta es gratis y sirve para enviar libros a tu lector y compartirlos. Al crearla guardamos tu correo electrónico, tu clave cifrada (nadie puede leerla), la fecha en que te registraste y la fecha de tu última entrada.',
      'No guardamos tus libros ni lo que lees en tu cuenta.',
    ],
  },
  {
    title: 'Envío a Kindle y otros lectores',
    body: [
      'Cuando envías un libro por correo, el archivo pasa por nuestro servidor y por el servicio de correo de Amazon Web Services solo para entregarlo. No lo guardamos. La dirección de tu lector queda guardada en este navegador.',
    ],
  },
  {
    title: 'Para qué usamos tus datos',
    body: [
      'Para darte acceso a tu cuenta, enviar los libros que pides y saber cuántas personas usan QBL-OS. No vendemos tus datos ni los usamos para publicidad de terceros. Si algún día te escribimos con novedades, podrás darte de baja en cada correo.',
    ],
  },
  {
    title: 'Métricas de uso',
    body: [
      'Para mejorar QBL-OS contamos, de forma anónima, qué funciones se usan: libros añadidos, abiertos, convertidos, descargados, enviados y compartidos, el formato del libro, el skin y el modo de lectura. No registramos títulos, el texto de lo que lees ni direcciones de correo.',
      'Usamos PostHog, que guarda un identificador anónimo en este navegador (no usamos cookies) y recibe la dirección IP como cualquier servicio web. Puedes apagar estas estadísticas al pie de la biblioteca, en «Estadísticas anónimas».',
    ],
  },
  {
    title: 'Con quién trabajamos',
    body: [
      'Supabase guarda las cuentas. Vercel aloja la aplicación. PostHog recibe las estadísticas anónimas. Amazon Web Services entrega los correos de envío. Cada uno trata los datos solo para prestar su servicio, y algunos están fuera de Chile.',
    ],
  },
  {
    title: 'Tus derechos',
    body: [
      'Puedes pedir ver, corregir o borrar tus datos, o cerrar tu cuenta, escribiendo a [correo de contacto]. Respondemos dentro de [plazo]. Estos derechos los reconoce la ley chilena de protección de datos personales.',
    ],
  },
  {
    title: 'Cambios',
    body: [
      'Si cambiamos esta política, lo diremos en la aplicación. Última actualización: [fecha].',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main className='bg-base-100 text-base-content min-h-screen overflow-y-auto px-5 py-8'>
      <article className='mx-auto flex max-w-2xl flex-col gap-6'>
        <a href={withBasePath('/library')} className='text-sm underline'>
          ← Volver a la biblioteca
        </a>
        <h1 className='text-2xl font-bold'>Política de privacidad de QBL-OS</h1>
        {sections.map((section) => (
          <section key={section.title} className='flex flex-col gap-2'>
            <h2 className='text-lg font-semibold'>{section.title}</h2>
            {section.body.map((paragraph) => (
              <p key={paragraph} className='leading-relaxed'>
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </article>
    </main>
  );
}
