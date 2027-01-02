export type CommunitySocialLinkType =
  | 'instagram'
  | 'whatsapp'
  | 'phone'
  | 'telegram'
  | 'facebook'
  | 'twitter'
  | 'web'
  | 'remeras'
  | 'otro';

export interface CommunitySocialLink {
  type: CommunitySocialLinkType;
  value: string;
  label: string;
}

export interface CommunityEvent {
  id: string;
  titulo: string;
  descripcion: string;
  imageUrl: string;
  contactNumber?: string;
  instagramUrl?: string;
  provincia: string;
  fechaTexto?: string;
  orden: number;
  activo: boolean;
  updatedAt?: string;
}

export interface CommunityPlace {
  id: string;
  nombre: string;
  direccion: string;
  googleMapsLink?: string;
  descripcion: string;
  provincia: string;
  images: string[];
  links: CommunitySocialLink[];
  isSponsor?: boolean;
  sponsorBannerUrl?: string;
  orden: number;
  activo: boolean;
  updatedAt?: string;
}

export const SOCIAL_LINK_TYPE_OPTIONS: { value: CommunitySocialLinkType; label: string; placeholder: string }[] = [
  { value: 'instagram', label: 'Instagram', placeholder: 'usuario_sin_arroba o URL' },
  { value: 'whatsapp', label: 'WhatsApp', placeholder: '5493517072173' },
  { value: 'phone', label: 'Teléfono', placeholder: '5493511234567' },
  { value: 'web', label: 'Sitio Web', placeholder: 'https://...' },
  { value: 'telegram', label: 'Telegram', placeholder: 't.me/usuario' },
  { value: 'facebook', label: 'Facebook', placeholder: 'usuario.facebook' },
  { value: 'twitter', label: 'X / Twitter', placeholder: 'usuario' },
  { value: 'remeras', label: 'Remeras / Tienda', placeholder: 'https://...' },
  { value: 'otro', label: 'Otro enlace', placeholder: 'https://...' },
];

export const COMMUNITY_PROVINCES: string[] = [
  'Córdoba',
  'Mendoza',
  'San Luis',
  'La Rioja',
  'Chubut',
  'Catamarca',
  'Tucumán',
  'Neuquén',
  'Jujuy',
  'Todas',
];

export function slugifyCommunityId(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\-\s]/g, '')
    .replace(/[\s\-]+/g, '-')
    .replace(/^-|-$/g, '');
}

// Initial seed data mirrored 1:1 from escalando_cordoba bundled assets
export const INITIAL_EVENTS_SEED: CommunityEvent[] = [
  {
    id: 'curso-iniciacion-roca-bannana',
    titulo: 'Curso de Iniciación a la Escalada en Roca',
    descripcion: `Domina el entorno natural, aprende a gestionar tu seguridad y a utilizar el equipo con la confianza que exige la montaña!

Pocos cupos disponibles!
Inicia 03-06-2026

¡Contactanos para reservar tu lugar!`,
    imageUrl: 'lib/assets/eventos/curso_bannana_juan/curso_bannana.jpeg',
    contactNumber: '5493517072173',
    instagramUrl: 'https://www.instagram.com/bannana.centro.de.escalada/',
    provincia: 'Córdoba',
    fechaTexto: 'Inicia 03-06-2026',
    orden: 0,
    activo: true,
  },
  {
    id: 'clases-infantiles-bannana',
    titulo: 'Clases Infantiles en Bannana',
    descripcion: `Vuelven las clases infantiles en Bannana

¿Buscás una actividad donde tus hijos se diviertan, desafíen sus límites y aprendan jugando? El 02/03 abrimos nuestras puertas para una nueva temporada llena de adrenalina y compañerismo en el muro.

🗓 Días: Lunes y Miércoles.
⏰ Horario: De 18:00 a 19:00 hs.
👤 Profes a cargo: Maxi Tula y Cande Pacheco.

Nuestras clases están enfocadas en el aprendizaje de técnicas de escalada, seguridad y, sobre todo, en fomentar la autoconfianza en un ambiente seguro y motivador.

¡Los cupos son limitados!
¡Escribinos por DM para más info e inscripciones!`,
    imageUrl: 'lib/assets/eventos/clases_bannana/curso_infantiles.png',
    contactNumber: '5493517072173',
    instagramUrl: 'https://www.instagram.com/bannana.centro.de.escalada/',
    provincia: 'Córdoba',
    fechaTexto: 'Lunes y Miércoles',
    orden: 1,
    activo: true,
  },
  {
    id: 'clases-juveniles-bannana',
    titulo: 'Clases Juveniles en Bannana',
    descripcion: `En febrero volvemos con todo a las clases de Juveniles en Bannana.

Este es tu lugar para desafiar tus límites, aprender técnica y compartir con amigos.
¡No importa si recién arrancás o si ya tenés experiencia!

🗓 ¿Cuándo? Lunes y miércoles.
⏰ Horario: De 18:30 a 20:00 hs.
💪 Profe: Dani Heredia.

📍 Inscripciones abiertas.
📩 Escribinos para asegurar tu lugar!`,
    imageUrl: 'lib/assets/eventos/clases_bannana/curso_juveniles.png',
    contactNumber: '5493517072173',
    instagramUrl: 'https://www.instagram.com/bannana.centro.de.escalada/',
    provincia: 'Córdoba',
    fechaTexto: 'Lunes y Miércoles',
    orden: 2,
    activo: true,
  },
  {
    id: 'difundi-tu-evento-o-curso',
    titulo: 'Difundí tu Evento o Curso',
    descripcion: `¿Sos organizador de eventos, cursos o salidas a la roca? 🧗‍♂️✨

Queremos que la comunidad escaladora de Córdoba esté siempre informada. Si tenés un evento, curso o actividad que quieras difundir, ¡este es el lugar!

✅ Alcance a toda la comunidad local.
✅ Información detallada y profesional.
✅ Enlaces directos a tu WhatsApp e Instagram.

Contactate con nosotros para incluir tu propuesta en la sección de Eventos y llegar a más escaladores. ¡Hagamos crecer la escalada juntos!`,
    imageUrl: 'lib/assets/logos/main_icon.png',
    contactNumber: '5493516121205',
    instagramUrl: 'https://www.instagram.com/clipappescalada',
    provincia: 'Todas',
    fechaTexto: '',
    orden: 3,
    activo: true,
  },
];

export const INITIAL_MUROS_SEED: CommunityPlace[] = [
  {
    id: 'banana-centro-de-escalada',
    nombre: 'Banana Centro de Escalada',
    direccion: 'Pedro Nancibene 2713, X5001 Córdoba',
    googleMapsLink: 'https://maps.app.goo.gl/g5r1rg6ayZNMkBhs5',
    descripcion: 'Lunes a Viernes 09:00 a 12:00 y 18:00 a 22:00',
    provincia: 'Córdoba',
    images: [
      'lib/assets/muros/banana/banana_main.jpeg',
      'lib/assets/muros/banana/bannana_1.png',
      'lib/assets/muros/banana/bannana_2.png',
      'lib/assets/muros/banana/bannana_3.png',
    ],
    links: [
      { type: 'instagram', value: 'bannana.centro.de.escalada', label: 'Instagram' },
      { type: 'whatsapp', value: '5493517072173', label: 'WhatsApp' },
      { type: 'telegram', value: 't.me/sample', label: 'Telegram' },
      { type: 'web', value: 'https://clipapp.com.ar', label: 'Web' },
    ],
    isSponsor: true,
    sponsorBannerUrl: 'lib/assets/sponsors/bannana.png',
    orden: 0,
    activo: true,
  },
  {
    id: 'roca-norte',
    nombre: 'Roca Norte',
    direccion: 'Domingo Albariños 8080, Cordoba, Argentina',
    googleMapsLink:
      'https://www.google.com/maps/search/?api=1&query=Domingo+Albariños+8080,+Cordoba,+Argentina',
    descripcion: 'Escuela de Escalada Deportiva',
    provincia: 'Córdoba',
    images: [
      'lib/assets/muros/roca_norte/roca_norte_1.jpeg',
      'lib/assets/muros/roca_norte/roca_norte_2.jpeg',
      'lib/assets/muros/roca_norte/roca_norte_logo.png',
    ],
    links: [
      { type: 'instagram', value: 'escalada.rocanorte', label: 'Instagram' },
      { type: 'whatsapp', value: '5493513930938', label: 'Juveniles' },
      { type: 'whatsapp', value: '5493512440591', label: 'Adultos' },
      {
        type: 'remeras',
        value:
          'https://docs.google.com/forms/d/e/1FAIpQLSfM8-55WYu15822lBhwRP9gEI9VTSfG-BMVoTTTAd6Y-rRCaA/viewform',
        label: 'Remeras',
      },
    ],
    isSponsor: true,
    sponsorBannerUrl: 'lib/assets/sponsors/roca_norte_logo.png',
    orden: 1,
    activo: true,
  },
];

export const INITIAL_TIENDAS_SEED: CommunityPlace[] = [
  {
    id: 'tu-tienda-de-escalada',
    nombre: 'Tu tienda de escalada',
    direccion: 'Avenida Córdoba 123, X5000',
    googleMapsLink: 'https://maps.app.goo.gl/EDNTHu5LXXPvzPa16',
    descripcion: 'Abierto de Lunes a Sábado de 10:00 a 19:00',
    provincia: 'Córdoba',
    images: [
      'lib/assets/tiendas/placeholder_2.jpg',
      'lib/assets/tiendas/placeholder_3.jpg',
      'lib/assets/tiendas/placeholder.jpeg',
    ],
    links: [
      { type: 'instagram', value: 'sample_tienda', label: 'Instagram' },
      { type: 'whatsapp', value: '5493517072173', label: 'WhatsApp' },
      { type: 'phone', value: '5493511234567', label: 'Teléfono' },
      { type: 'facebook', value: 'sample.facebook', label: 'Facebook' },
      { type: 'web', value: 'https://clipapp.com.ar', label: 'Web' },
    ],
    orden: 0,
    activo: true,
  },
  {
    id: 'tienda-de-muestra',
    nombre: 'Tienda de muestra',
    direccion: 'Avenida Mitre 456, Córdoba',
    googleMapsLink: 'https://maps.app.goo.gl/EDNTHu5LXXPvzPa16',
    descripcion: 'Lunes a Viernes de 09:00 a 18:00',
    provincia: 'Córdoba',
    images: [
      'lib/assets/tiendas/placeholder.jpeg',
      'lib/assets/tiendas/placeholder_2.jpg',
      'lib/assets/tiendas/placeholder_3.jpg',
    ],
    links: [
      { type: 'instagram', value: 'tienda_muestra', label: 'Instagram' },
      { type: 'whatsapp', value: '5493516789123', label: 'WhatsApp' },
      { type: 'phone', value: '5493515554321', label: 'Teléfono' },
      { type: 'twitter', value: 'sample.twitter', label: 'X' },
    ],
    orden: 1,
    activo: true,
  },
];
