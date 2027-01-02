'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useAdmin } from '../layout';
import {
  CommunityEvent,
  CommunityPlace,
  CommunitySocialLink,
  CommunitySocialLinkType,
  COMMUNITY_PROVINCES,
  SOCIAL_LINK_TYPE_OPTIONS,
  INITIAL_EVENTS_SEED,
  INITIAL_MUROS_SEED,
  INITIAL_TIENDAS_SEED,
  slugifyCommunityId,
} from '@/lib/communityData';
import { db, storage } from '@/lib/firebase';
import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ref,
  uploadBytes,
  getDownloadURL,
  listAll,
  deleteObject,
} from 'firebase/storage';
import {
  Calendar,
  Building2,
  ShoppingBag,
  Plus,
  Edit3,
  Trash2,
  Save,
  X,
  Check,
  AlertTriangle,
  RefreshCw,
  ChevronUp,
  ChevronDown,
  Image as ImageIcon,
  Link as LinkIcon,
  Eye,
  EyeOff,
  Database,
  MapPin,
} from 'lucide-react';

type TabKey = 'eventos' | 'muros' | 'tiendas';

function isRemoteUrl(url?: string): boolean {
  return Boolean(url && (url.startsWith('http://') || url.startsWith('https://')));
}

export default function ComunidadAdminPage() {
  const { isDemoMode } = useAdmin();

  const [activeTab, setActiveTab] = useState<TabKey>('eventos');
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [muros, setMuros] = useState<CommunityPlace[]>([]);
  const [tiendas, setTiendas] = useState<CommunityPlace[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Event modal state
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventForm, setEventForm] = useState<Omit<CommunityEvent, 'id' | 'updatedAt'>>({
    titulo: '',
    descripcion: '',
    imageUrl: '',
    contactNumber: '',
    instagramUrl: '',
    provincia: 'Córdoba',
    fechaTexto: '',
    orden: 0,
    activo: true,
  });

  // Place (Muro / Tienda) modal state
  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [placeModalCollection, setPlaceModalCollection] = useState<'muros' | 'tiendas'>('muros');
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [placeForm, setPlaceForm] = useState<Omit<CommunityPlace, 'id' | 'updatedAt'>>({
    nombre: '',
    direccion: '',
    googleMapsLink: '',
    descripcion: '',
    provincia: 'Córdoba',
    images: [],
    links: [],
    isSponsor: false,
    sponsorBannerUrl: '',
    orden: 0,
    activo: true,
  });
  const [newImageUrlInput, setNewImageUrlInput] = useState('');

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      if (isDemoMode) {
        const storedEv = localStorage.getItem('clipapp_demo_eventos');
        const storedMu = localStorage.getItem('clipapp_demo_muros');
        const storedTi = localStorage.getItem('clipapp_demo_tiendas');
        setEvents(storedEv ? JSON.parse(storedEv) : INITIAL_EVENTS_SEED);
        setMuros(storedMu ? JSON.parse(storedMu) : INITIAL_MUROS_SEED);
        setTiendas(storedTi ? JSON.parse(storedTi) : INITIAL_TIENDAS_SEED);
      } else {
        const [evSnap, muSnap, tiSnap] = await Promise.all([
          getDocs(collection(db, 'eventos')),
          getDocs(collection(db, 'muros')),
          getDocs(collection(db, 'tiendas')),
        ]);

        const loadedEvents: CommunityEvent[] = evSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              titulo: String(data.titulo || ''),
              descripcion: String(data.descripcion || ''),
              imageUrl: String(data.imageUrl || ''),
              contactNumber: data.contactNumber ? String(data.contactNumber) : '',
              instagramUrl: data.instagramUrl ? String(data.instagramUrl) : '',
              provincia: String(data.provincia || 'Córdoba'),
              fechaTexto: data.fechaTexto ? String(data.fechaTexto) : '',
              orden: typeof data.orden === 'number' ? data.orden : 0,
              activo: data.activo !== false,
            };
          })
          .sort((a, b) => a.orden - b.orden);

        const mapPlaces = (snap: typeof muSnap): CommunityPlace[] =>
          snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                nombre: String(data.nombre || ''),
                direccion: String(data.direccion || ''),
                googleMapsLink: data.googleMapsLink ? String(data.googleMapsLink) : '',
                descripcion: String(data.descripcion || ''),
                provincia: String(data.provincia || 'Córdoba'),
                images: Array.isArray(data.images) ? data.images.map(String) : [],
                links: Array.isArray(data.links)
                  ? data.links.map((l: CommunitySocialLink) => ({
                      type: (l.type || 'otro') as CommunitySocialLinkType,
                      value: String(l.value || ''),
                      label: String(l.label || ''),
                    }))
                  : [],
                isSponsor: data.isSponsor === true,
                sponsorBannerUrl: data.sponsorBannerUrl ? String(data.sponsorBannerUrl) : '',
                orden: typeof data.orden === 'number' ? data.orden : 0,
                activo: data.activo !== false,
              };
            })
            .sort((a, b) => a.orden - b.orden);

        setEvents(loadedEvents);
        setMuros(mapPlaces(muSnap));
        setTiendas(mapPlaces(tiSnap));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al cargar comunidad: ${msg}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const persistDemo = (key: TabKey, data: unknown) => {
    localStorage.setItem(`clipapp_demo_${key}`, JSON.stringify(data));
  };

  // ============================================================================
  // Seed initial bundled data into Firestore
  // ============================================================================
  const handleSeedCollection = async (tab: TabKey) => {
    if (
      !window.confirm(
        `¿Cargar los datos iniciales de "${tab}" en Firestore? Solo se escribirán los ítems semilla.`
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      if (tab === 'eventos') {
        if (isDemoMode) {
          setEvents(INITIAL_EVENTS_SEED);
          persistDemo('eventos', INITIAL_EVENTS_SEED);
        } else {
          for (const ev of INITIAL_EVENTS_SEED) {
            await setDoc(doc(db, 'eventos', ev.id), {
              titulo: ev.titulo,
              descripcion: ev.descripcion,
              imageUrl: ev.imageUrl,
              contactNumber: ev.contactNumber || '',
              instagramUrl: ev.instagramUrl || '',
              provincia: ev.provincia,
              fechaTexto: ev.fechaTexto || '',
              orden: ev.orden,
              activo: ev.activo,
              updatedAt: serverTimestamp(),
            });
          }
          await loadAll();
        }
      } else {
        const seed = tab === 'muros' ? INITIAL_MUROS_SEED : INITIAL_TIENDAS_SEED;
        if (isDemoMode) {
          if (tab === 'muros') setMuros(seed);
          else setTiendas(seed);
          persistDemo(tab, seed);
        } else {
          for (const item of seed) {
            await setDoc(doc(db, tab, item.id), {
              nombre: item.nombre,
              direccion: item.direccion,
              googleMapsLink: item.googleMapsLink || '',
              descripcion: item.descripcion,
              provincia: item.provincia,
              images: item.images,
              links: item.links,
              isSponsor: item.isSponsor === true,
              sponsorBannerUrl: item.sponsorBannerUrl || '',
              orden: item.orden,
              activo: item.activo,
              updatedAt: serverTimestamp(),
            });
          }
          await loadAll();
        }
      }
      setToast({ text: `Datos iniciales de ${tab} cargados correctamente.`, type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al cargar semilla: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  // ============================================================================
  // EVENTS CRUD
  // ============================================================================
  const openCreateEvent = () => {
    setEditingEventId(null);
    setEventForm({
      titulo: '',
      descripcion: '',
      imageUrl: '',
      contactNumber: '',
      instagramUrl: '',
      provincia: 'Córdoba',
      fechaTexto: '',
      orden: events.length,
      activo: true,
    });
    setEventModalOpen(true);
  };

  const openEditEvent = (ev: CommunityEvent) => {
    setEditingEventId(ev.id);
    setEventForm({
      titulo: ev.titulo,
      descripcion: ev.descripcion,
      imageUrl: ev.imageUrl,
      contactNumber: ev.contactNumber || '',
      instagramUrl: ev.instagramUrl || '',
      provincia: ev.provincia || 'Córdoba',
      fechaTexto: ev.fechaTexto || '',
      orden: ev.orden,
      activo: ev.activo,
    });
    setEventModalOpen(true);
  };

  const handleUploadEventImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const targetId = editingEventId || slugifyCommunityId(eventForm.titulo || `evento-${Date.now()}`);
      const ext = file.name.split('.').pop() || 'jpg';
      const storageRef = ref(storage, `comunidad/eventos/${targetId}/cover_${Date.now()}.${ext}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      setEventForm((prev) => ({ ...prev, imageUrl: url }));
      setToast({ text: 'Imagen de evento subida a Storage.', type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al subir imagen: ${msg}`, type: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventForm.titulo.trim()) return;

    const id =
      editingEventId ||
      slugifyCommunityId(eventForm.titulo) ||
      `evento-${Date.now()}`;

    const payload: CommunityEvent = {
      id,
      titulo: eventForm.titulo.trim(),
      descripcion: eventForm.descripcion.trim(),
      imageUrl: eventForm.imageUrl.trim(),
      contactNumber: (eventForm.contactNumber || '').replace(/[^\d]/g, ''),
      instagramUrl: (eventForm.instagramUrl || '').trim(),
      provincia: eventForm.provincia || 'Córdoba',
      fechaTexto: (eventForm.fechaTexto || '').trim(),
      orden: Number(eventForm.orden) || 0,
      activo: eventForm.activo,
    };

    setSaving(true);
    try {
      if (isDemoMode) {
        const next = editingEventId
          ? events.map((ev) => (ev.id === id ? payload : ev))
          : [...events, payload];
        next.sort((a, b) => a.orden - b.orden);
        setEvents(next);
        persistDemo('eventos', next);
      } else {
        await setDoc(doc(db, 'eventos', id), {
          titulo: payload.titulo,
          descripcion: payload.descripcion,
          imageUrl: payload.imageUrl,
          contactNumber: payload.contactNumber || '',
          instagramUrl: payload.instagramUrl || '',
          provincia: payload.provincia,
          fechaTexto: payload.fechaTexto || '',
          orden: payload.orden,
          activo: payload.activo,
          updatedAt: serverTimestamp(),
        });
        await loadAll();
      }
      setEventModalOpen(false);
      setToast({
        text: editingEventId ? 'Evento actualizado.' : 'Evento creado correctamente.',
        type: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al guardar evento: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEventActive = async (ev: CommunityEvent) => {
    const nextActivo = !ev.activo;
    setSaving(true);
    try {
      if (isDemoMode) {
        const next = events.map((item) => (item.id === ev.id ? { ...item, activo: nextActivo } : item));
        setEvents(next);
        persistDemo('eventos', next);
      } else {
        await updateDoc(doc(db, 'eventos', ev.id), {
          activo: nextActivo,
          updatedAt: serverTimestamp(),
        });
        setEvents((prev) => prev.map((item) => (item.id === ev.id ? { ...item, activo: nextActivo } : item)));
      }
      setToast({ text: nextActivo ? 'Evento visible en la app.' : 'Evento ocultado.', type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleReorderEvent = async (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= events.length) return;

    const reordered = [...events];
    const tmp = reordered[index];
    reordered[index] = reordered[target];
    reordered[target] = tmp;

    const withOrder = reordered.map((item, idx) => ({ ...item, orden: idx }));
    setEvents(withOrder);

    if (isDemoMode) {
      persistDemo('eventos', withOrder);
      return;
    }

    setSaving(true);
    try {
      await Promise.all(
        withOrder.map((item) =>
          updateDoc(doc(db, 'eventos', item.id), { orden: item.orden, updatedAt: serverTimestamp() })
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error reordenando: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async (ev: CommunityEvent) => {
    if (!window.confirm(`¿Eliminar el evento "${ev.titulo}"? Esta acción no se puede deshacer.`)) return;
    setSaving(true);
    try {
      if (isDemoMode) {
        const next = events.filter((item) => item.id !== ev.id);
        setEvents(next);
        persistDemo('eventos', next);
      } else {
        await deleteDoc(doc(db, 'eventos', ev.id));
        try {
          const folderRef = ref(storage, `comunidad/eventos/${ev.id}`);
          const listed = await listAll(folderRef);
          await Promise.all(listed.items.map((itemRef) => deleteObject(itemRef)));
        } catch {
          // Ignore if folder empty
        }
        setEvents((prev) => prev.filter((item) => item.id !== ev.id));
      }
      setToast({ text: 'Evento eliminado.', type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al eliminar: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  // ============================================================================
  // PLACES (MUROS & TIENDAS) CRUD
  // ============================================================================
  const openCreatePlace = (col: 'muros' | 'tiendas') => {
    const list = col === 'muros' ? muros : tiendas;
    setPlaceModalCollection(col);
    setEditingPlaceId(null);
    setPlaceForm({
      nombre: '',
      direccion: '',
      googleMapsLink: '',
      descripcion: '',
      provincia: 'Córdoba',
      images: [],
      links: [{ type: 'instagram', value: '', label: 'Instagram' }],
      isSponsor: false,
      sponsorBannerUrl: '',
      orden: list.length,
      activo: true,
    });
    setNewImageUrlInput('');
    setPlaceModalOpen(true);
  };

  const openEditPlace = (col: 'muros' | 'tiendas', place: CommunityPlace) => {
    setPlaceModalCollection(col);
    setEditingPlaceId(place.id);
    setPlaceForm({
      nombre: place.nombre,
      direccion: place.direccion,
      googleMapsLink: place.googleMapsLink || '',
      descripcion: place.descripcion,
      provincia: place.provincia || 'Córdoba',
      images: [...place.images],
      links: place.links.map((l) => ({ ...l })),
      isSponsor: place.isSponsor === true,
      sponsorBannerUrl: place.sponsorBannerUrl || '',
      orden: place.orden,
      activo: place.activo,
    });
    setNewImageUrlInput('');
    setPlaceModalOpen(true);
  };

  const handleUploadPlaceImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const targetId = editingPlaceId || slugifyCommunityId(placeForm.nombre || `item-${Date.now()}`);
      const uploadedUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const ext = file.name.split('.').pop() || 'jpg';
        const storageRef = ref(
          storage,
          `comunidad/${placeModalCollection}/${targetId}/img_${Date.now()}_${i}.${ext}`
        );
        await uploadBytes(storageRef, file);
        uploadedUrls.push(await getDownloadURL(storageRef));
      }
      setPlaceForm((prev) => ({
        ...prev,
        images: [...prev.images, ...uploadedUrls],
      }));
      setToast({ text: `${uploadedUrls.length} imagen(es) subida(s).`, type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al subir imagen: ${msg}`, type: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleUploadSponsorBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const targetId = editingPlaceId || slugifyCommunityId(placeForm.nombre || `item-${Date.now()}`);
      const ext = file.name.split('.').pop() || 'png';
      const storageRef = ref(
        storage,
        `comunidad/${placeModalCollection}/${targetId}/sponsor_${Date.now()}.${ext}`
      );
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      setPlaceForm((prev) => ({ ...prev, sponsorBannerUrl: url }));
      setToast({ text: 'Banner de sponsor subido a Storage.', type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al subir banner: ${msg}`, type: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleSavePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeForm.nombre.trim()) return;

    const col = placeModalCollection;
    const id =
      editingPlaceId ||
      slugifyCommunityId(placeForm.nombre) ||
      `${col}-${Date.now()}`;

    const cleanLinks = placeForm.links
      .map((l) => ({
        type: l.type,
        value: l.value.trim(),
        label: l.label.trim() || SOCIAL_LINK_TYPE_OPTIONS.find((o) => o.value === l.type)?.label || 'Link',
      }))
      .filter((l) => l.value.length > 0);

    const payload: CommunityPlace = {
      id,
      nombre: placeForm.nombre.trim(),
      direccion: placeForm.direccion.trim(),
      googleMapsLink: (placeForm.googleMapsLink || '').trim(),
      descripcion: placeForm.descripcion.trim(),
      provincia: placeForm.provincia || 'Córdoba',
      images: placeForm.images.map((u) => u.trim()).filter(Boolean),
      links: cleanLinks,
      isSponsor: placeForm.isSponsor === true,
      sponsorBannerUrl: (placeForm.sponsorBannerUrl || '').trim(),
      orden: Number(placeForm.orden) || 0,
      activo: placeForm.activo,
    };

    setSaving(true);
    try {
      if (isDemoMode) {
        const list = col === 'muros' ? muros : tiendas;
        const next = editingPlaceId
          ? list.map((item) => (item.id === id ? payload : item))
          : [...list, payload];
        next.sort((a, b) => a.orden - b.orden);
        if (col === 'muros') setMuros(next);
        else setTiendas(next);
        persistDemo(col, next);
      } else {
        await setDoc(doc(db, col, id), {
          nombre: payload.nombre,
          direccion: payload.direccion,
          googleMapsLink: payload.googleMapsLink || '',
          descripcion: payload.descripcion,
          provincia: payload.provincia,
          images: payload.images,
          links: payload.links,
          isSponsor: payload.isSponsor === true,
          sponsorBannerUrl: payload.sponsorBannerUrl || '',
          orden: payload.orden,
          activo: payload.activo,
          updatedAt: serverTimestamp(),
        });
        await loadAll();
      }
      setPlaceModalOpen(false);
      setToast({
        text: `${col === 'muros' ? 'Muro' : 'Tienda'} guardado correctamente.`,
        type: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al guardar: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePlaceActive = async (col: 'muros' | 'tiendas', place: CommunityPlace) => {
    const nextActivo = !place.activo;
    setSaving(true);
    try {
      const updateList = (prev: CommunityPlace[]) =>
        prev.map((item) => (item.id === place.id ? { ...item, activo: nextActivo } : item));
      if (isDemoMode) {
        const next = updateList(col === 'muros' ? muros : tiendas);
        if (col === 'muros') setMuros(next);
        else setTiendas(next);
        persistDemo(col, next);
      } else {
        await updateDoc(doc(db, col, place.id), {
          activo: nextActivo,
          updatedAt: serverTimestamp(),
        });
        if (col === 'muros') setMuros(updateList);
        else setTiendas(updateList);
      }
      setToast({ text: nextActivo ? 'Visible en la app.' : 'Oculto en la app.', type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleReorderPlace = async (col: 'muros' | 'tiendas', index: number, direction: 'up' | 'down') => {
    const list = col === 'muros' ? muros : tiendas;
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) return;

    const reordered = [...list];
    const tmp = reordered[index];
    reordered[index] = reordered[target];
    reordered[target] = tmp;

    const withOrder = reordered.map((item, idx) => ({ ...item, orden: idx }));
    if (col === 'muros') setMuros(withOrder);
    else setTiendas(withOrder);

    if (isDemoMode) {
      persistDemo(col, withOrder);
      return;
    }

    setSaving(true);
    try {
      await Promise.all(
        withOrder.map((item) =>
          updateDoc(doc(db, col, item.id), { orden: item.orden, updatedAt: serverTimestamp() })
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error reordenando: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlace = async (col: 'muros' | 'tiendas', place: CommunityPlace) => {
    if (!window.confirm(`¿Eliminar "${place.nombre}" y sus imágenes de Storage?`)) return;
    setSaving(true);
    try {
      if (isDemoMode) {
        const next = (col === 'muros' ? muros : tiendas).filter((item) => item.id !== place.id);
        if (col === 'muros') setMuros(next);
        else setTiendas(next);
        persistDemo(col, next);
      } else {
        await deleteDoc(doc(db, col, place.id));
        try {
          const folderRef = ref(storage, `comunidad/${col}/${place.id}`);
          const listed = await listAll(folderRef);
          await Promise.all(listed.items.map((itemRef) => deleteObject(itemRef)));
        } catch {
          // Ignore if folder empty
        }
        if (col === 'muros') setMuros((prev) => prev.filter((item) => item.id !== place.id));
        else setTiendas((prev) => prev.filter((item) => item.id !== place.id));
      }
      setToast({ text: 'Eliminado correctamente.', type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ text: `Error al eliminar: ${msg}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-zinc-400">
        <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-sm font-medium">Cargando sección Comunidad...</p>
      </div>
    );
  }

  const renderPlacesList = (col: 'muros' | 'tiendas', list: CommunityPlace[]) => {
    const singular = col === 'muros' ? 'Muro' : 'Tienda';
    if (list.length === 0) {
      return (
        <div className="p-10 bg-zinc-900/50 border border-dashed border-zinc-800 rounded-3xl text-center space-y-4">
          {col === 'muros' ? (
            <Building2 className="w-10 h-10 text-zinc-500 mx-auto" />
          ) : (
            <ShoppingBag className="w-10 h-10 text-zinc-500 mx-auto" />
          )}
          <h3 className="text-base font-bold text-white">No hay {col} cargados en Firestore</h3>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Podés crear uno nuevo desde cero o importar los datos actuales de la app móvil en un clic.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <button
              onClick={() => handleSeedCollection(col)}
              disabled={saving}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-bold rounded-xl border border-zinc-700 flex items-center gap-2 transition"
            >
              <Database className="w-4 h-4 text-emerald-400" />
              Cargar datos iniciales
            </button>
            <button
              onClick={() => openCreatePlace(col)}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold rounded-xl flex items-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" /> Nuevo {singular}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {list.map((place, idx) => (
          <div
            key={place.id}
            className={`bg-zinc-900/80 border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-4 transition ${
              place.activo ? 'border-zinc-800 hover:border-zinc-700' : 'border-zinc-800/60 opacity-60'
            }`}
          >
            {/* Reorder */}
            <div className="flex sm:flex-col items-center gap-1">
              <button
                onClick={() => handleReorderPlace(col, idx, 'up')}
                disabled={idx === 0 || saving}
                className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 rounded hover:bg-zinc-800"
                title="Subir"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <span className="text-[10px] font-mono text-zinc-500">#{idx + 1}</span>
              <button
                onClick={() => handleReorderPlace(col, idx, 'down')}
                disabled={idx === list.length - 1 || saving}
                className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 rounded hover:bg-zinc-800"
                title="Bajar"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>

            {/* Thumbnail */}
            <div className="w-20 h-16 rounded-xl bg-zinc-950 border border-zinc-800 overflow-hidden flex items-center justify-center flex-shrink-0">
              {place.images[0] && isRemoteUrl(place.images[0]) ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={place.images[0]} alt={place.nombre} className="w-full h-full object-cover" />
              ) : (
                <ImageIcon className="w-6 h-6 text-zinc-600" />
              )}
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-bold text-white text-sm truncate">{place.nombre}</h4>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                    place.activo
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                  }`}
                >
                  {place.activo ? 'Activo' : 'Oculto'}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                  {place.provincia}
                </span>
                {place.isSponsor && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 font-bold">
                    ★ Sponsor
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 flex items-center gap-1 truncate">
                <MapPin className="w-3.5 h-3.5 text-zinc-500 flex-shrink-0" />
                {place.direccion || 'Sin dirección'}
              </p>
              <p className="text-[11px] text-zinc-500 truncate">
                {place.images.length} foto(s) · {place.links.length} enlace(s) · {place.descripcion}
              </p>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-1.5 self-end sm:self-center">
              <button
                onClick={() => handleTogglePlaceActive(col, place)}
                disabled={saving}
                className="p-2 text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 rounded-lg transition"
                title={place.activo ? 'Ocultar en app' : 'Mostrar en app'}
              >
                {place.activo ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
              <button
                onClick={() => openEditPlace(col, place)}
                className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition"
                title="Editar"
              >
                <Edit3 className="w-4 h-4" />
              </button>
              <button
                onClick={() => handleDeletePlace(col, place)}
                disabled={saving}
                className="p-2 text-zinc-400 hover:text-red-400 hover:bg-red-950/30 rounded-lg transition"
                title="Eliminar"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 px-5 py-3 rounded-xl shadow-2xl flex items-center gap-3 z-50 border text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-zinc-900 border-emerald-500/30 text-emerald-400'
              : toast.type === 'error'
              ? 'bg-red-950 border-red-800 text-red-200'
              : 'bg-zinc-900 border-zinc-700 text-zinc-200'
          }`}
        >
          {toast.type === 'success' ? <Check className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Header + Tabs */}
      <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-white">Gestión de Comunidad</h3>
          <p className="text-xs text-zinc-400 mt-1">
            Sincronizado en tiempo real (con caché offline en la app) con las colecciones{' '}
            <code className="text-emerald-400">eventos</code>, <code className="text-emerald-400">muros</code> y{' '}
            <code className="text-emerald-400">tiendas</code>.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={loadAll}
            disabled={saving}
            className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-400 hover:text-white transition"
            title="Recargar"
          >
            <RefreshCw className={`w-4 h-4 ${saving ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => {
              if (activeTab === 'eventos') openCreateEvent();
              else openCreatePlace(activeTab);
            }}
            className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold rounded-xl flex items-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" />
            {activeTab === 'eventos' ? 'Nuevo Evento' : activeTab === 'muros' ? 'Nuevo Muro' : 'Nueva Tienda'}
          </button>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="flex items-center gap-2 bg-zinc-900/60 p-1.5 rounded-2xl border border-zinc-800 w-fit">
        {(
          [
            { key: 'eventos', label: 'Eventos', count: events.length, icon: Calendar },
            { key: 'muros', label: 'Muros', count: muros.length, icon: Building2 },
            { key: 'tiendas', label: 'Tiendas', count: tiendas.length, icon: ShoppingBag },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
                active
                  ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                  active ? 'bg-zinc-950/20 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Content */}
      {activeTab === 'eventos' ? (
        events.length === 0 ? (
          <div className="p-10 bg-zinc-900/50 border border-dashed border-zinc-800 rounded-3xl text-center space-y-4">
            <Calendar className="w-10 h-10 text-zinc-500 mx-auto" />
            <h3 className="text-base font-bold text-white">No hay eventos cargados en Firestore</h3>
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              Podés crear un evento nuevo o importar los 4 eventos actuales de la app móvil en un clic.
            </p>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <button
                onClick={() => handleSeedCollection('eventos')}
                disabled={saving}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-bold rounded-xl border border-zinc-700 flex items-center gap-2 transition"
              >
                <Database className="w-4 h-4 text-emerald-400" />
                Cargar datos iniciales
              </button>
              <button
                onClick={openCreateEvent}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold rounded-xl flex items-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4" /> Nuevo Evento
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {events.map((ev, idx) => (
              <div
                key={ev.id}
                className={`bg-zinc-900/80 border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-4 transition ${
                  ev.activo ? 'border-zinc-800 hover:border-zinc-700' : 'border-zinc-800/60 opacity-60'
                }`}
              >
                <div className="flex sm:flex-col items-center gap-1">
                  <button
                    onClick={() => handleReorderEvent(idx, 'up')}
                    disabled={idx === 0 || saving}
                    className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 rounded hover:bg-zinc-800"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <span className="text-[10px] font-mono text-zinc-500">#{idx + 1}</span>
                  <button
                    onClick={() => handleReorderEvent(idx, 'down')}
                    disabled={idx === events.length - 1 || saving}
                    className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 rounded hover:bg-zinc-800"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>

                <div className="w-20 h-16 rounded-xl bg-zinc-950 border border-zinc-800 overflow-hidden flex items-center justify-center flex-shrink-0">
                  {isRemoteUrl(ev.imageUrl) ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={ev.imageUrl} alt={ev.titulo} className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-zinc-600" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-bold text-white text-sm truncate">{ev.titulo}</h4>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                        ev.activo
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                      }`}
                    >
                      {ev.activo ? 'Activo' : 'Oculto'}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                      {ev.provincia}
                    </span>
                    {ev.fechaTexto && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400">
                        {ev.fechaTexto}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 line-clamp-2">{ev.descripcion}</p>
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-center">
                  <button
                    onClick={() => handleToggleEventActive(ev)}
                    disabled={saving}
                    className="p-2 text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 rounded-lg transition"
                    title={ev.activo ? 'Ocultar' : 'Mostrar'}
                  >
                    {ev.activo ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                  <button
                    onClick={() => openEditEvent(ev)}
                    className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition"
                    title="Editar"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDeleteEvent(ev)}
                    disabled={saving}
                    className="p-2 text-zinc-400 hover:text-red-400 hover:bg-red-950/30 rounded-lg transition"
                    title="Eliminar"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'muros' ? (
        renderPlacesList('muros', muros)
      ) : (
        renderPlacesList('tiendas', tiendas)
      )}

      {/* EVENT MODAL */}
      {eventModalOpen && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
          <div className="bg-zinc-900 border border-zinc-800 w-full max-w-xl rounded-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <h3 className="font-bold text-white text-base">
                {editingEventId ? 'Editar Evento' : 'Nuevo Evento'}
              </h3>
              <button onClick={() => setEventModalOpen(false)} className="text-zinc-500 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} className="space-y-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Título *</label>
                <input
                  type="text"
                  required
                  value={eventForm.titulo}
                  onChange={(e) => setEventForm({ ...eventForm, titulo: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Provincia</label>
                  <select
                    value={eventForm.provincia}
                    onChange={(e) => setEventForm({ ...eventForm, provincia: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  >
                    {COMMUNITY_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Fecha / Horario corto (opcional)</label>
                  <input
                    type="text"
                    placeholder="Ej: Inicia 03-06-2026"
                    value={eventForm.fechaTexto || ''}
                    onChange={(e) => setEventForm({ ...eventForm, fechaTexto: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Descripción *</label>
                <textarea
                  rows={5}
                  required
                  value={eventForm.descripcion}
                  onChange={(e) => setEventForm({ ...eventForm, descripcion: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Imagen de portada</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="https://... o subir imagen"
                    value={eventForm.imageUrl}
                    onChange={(e) => setEventForm({ ...eventForm, imageUrl: e.target.value })}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                  <label className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-xs font-semibold text-zinc-200 cursor-pointer flex items-center gap-1.5">
                    {uploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                    <span>Subir</span>
                    <input type="file" accept="image/*" onChange={handleUploadEventImage} className="hidden" disabled={uploading} />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">WhatsApp / Teléfono (solo números)</label>
                  <input
                    type="text"
                    placeholder="5493517072173"
                    value={eventForm.contactNumber || ''}
                    onChange={(e) => setEventForm({ ...eventForm, contactNumber: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Instagram URL</label>
                  <input
                    type="text"
                    placeholder="https://www.instagram.com/..."
                    value={eventForm.instagramUrl || ''}
                    onChange={(e) => setEventForm({ ...eventForm, instagramUrl: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={eventForm.activo}
                  onChange={(e) => setEventForm({ ...eventForm, activo: e.target.checked })}
                  className="accent-emerald-500 w-4 h-4"
                />
                Visible en la app móvil
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEventModalOpen(false)}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold rounded-xl flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" /> Guardar Evento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PLACE MODAL (MUROS & TIENDAS) */}
      {placeModalOpen && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
          <div className="bg-zinc-900 border border-zinc-800 w-full max-w-2xl rounded-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <h3 className="font-bold text-white text-base">
                {editingPlaceId ? 'Editar' : 'Crear'} {placeModalCollection === 'muros' ? 'Muro' : 'Tienda'}
              </h3>
              <button onClick={() => setPlaceModalOpen(false)} className="text-zinc-500 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePlace} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Nombre *</label>
                  <input
                    type="text"
                    required
                    value={placeForm.nombre}
                    onChange={(e) => setPlaceForm({ ...placeForm, nombre: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Provincia</label>
                  <select
                    value={placeForm.provincia}
                    onChange={(e) => setPlaceForm({ ...placeForm, provincia: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  >
                    {COMMUNITY_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Dirección *</label>
                  <input
                    type="text"
                    required
                    value={placeForm.direccion}
                    onChange={(e) => setPlaceForm({ ...placeForm, direccion: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Link a Google Maps</label>
                  <input
                    type="text"
                    placeholder="https://maps.app.goo.gl/..."
                    value={placeForm.googleMapsLink || ''}
                    onChange={(e) => setPlaceForm({ ...placeForm, googleMapsLink: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Descripción / Horarios *</label>
                <textarea
                  rows={3}
                  required
                  value={placeForm.descripcion}
                  onChange={(e) => setPlaceForm({ ...placeForm, descripcion: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
                />
              </div>

              {/* Gallery Manager */}
              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-emerald-400" />
                    Galería de Imágenes ({placeForm.images.length})
                  </label>
                  <label className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-xs font-semibold text-zinc-200 cursor-pointer flex items-center gap-1.5">
                    {uploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>Subir fotos</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleUploadPlaceImages}
                      className="hidden"
                      disabled={uploading}
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="O pegar URL de imagen..."
                    value={newImageUrlInput}
                    onChange={(e) => setNewImageUrlInput(e.target.value)}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newImageUrlInput.trim()) return;
                      setPlaceForm((prev) => ({
                        ...prev,
                        images: [...prev.images, newImageUrlInput.trim()],
                      }));
                      setNewImageUrlInput('');
                    }}
                    className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 rounded-xl font-semibold"
                  >
                    Añadir URL
                  </button>
                </div>

                {placeForm.images.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {placeForm.images.map((imgUrl, idx) => (
                      <div
                        key={`${imgUrl}-${idx}`}
                        className="flex items-center gap-2 bg-zinc-950/70 border border-zinc-800 rounded-xl p-2"
                      >
                        <div className="w-10 h-10 rounded-lg bg-zinc-900 overflow-hidden flex items-center justify-center flex-shrink-0">
                          {isRemoteUrl(imgUrl) ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-zinc-600" />
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-400 truncate flex-1 font-mono">{imgUrl}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setPlaceForm((prev) => ({
                              ...prev,
                              images: prev.images.filter((_, i) => i !== idx),
                            }));
                          }}
                          className="p-1 text-zinc-500 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Social Links Editor */}
              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                    <LinkIcon className="w-4 h-4 text-emerald-400" />
                    Enlaces y Redes ({placeForm.links.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPlaceForm((prev) => ({
                        ...prev,
                        links: [...prev.links, { type: 'whatsapp', value: '', label: 'WhatsApp' }],
                      }))
                    }
                    className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-emerald-400 text-xs font-bold rounded-lg flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar Link
                  </button>
                </div>

                {placeForm.links.map((link, idx) => {
                  const opt = SOCIAL_LINK_TYPE_OPTIONS.find((o) => o.value === link.type);
                  return (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <select
                        value={link.type}
                        onChange={(e) => {
                          const newType = e.target.value as CommunitySocialLinkType;
                          const defLabel = SOCIAL_LINK_TYPE_OPTIONS.find((o) => o.value === newType)?.label || '';
                          setPlaceForm((prev) => ({
                            ...prev,
                            links: prev.links.map((l, i) =>
                              i === idx ? { ...l, type: newType, label: l.label || defLabel } : l
                            ),
                          }));
                        }}
                        className="col-span-3 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white outline-none"
                      >
                        {SOCIAL_LINK_TYPE_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Etiqueta (ej: Juveniles)"
                        value={link.label}
                        onChange={(e) =>
                          setPlaceForm((prev) => ({
                            ...prev,
                            links: prev.links.map((l, i) => (i === idx ? { ...l, label: e.target.value } : l)),
                          }))
                        }
                        className="col-span-3 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white outline-none"
                      />
                      <input
                        type="text"
                        placeholder={opt?.placeholder || 'Valor / URL'}
                        value={link.value}
                        onChange={(e) =>
                          setPlaceForm((prev) => ({
                            ...prev,
                            links: prev.links.map((l, i) => (i === idx ? { ...l, value: e.target.value } : l)),
                          }))
                        }
                        className="col-span-5 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPlaceForm((prev) => ({
                            ...prev,
                            links: prev.links.filter((_, i) => i !== idx),
                          }))
                        }
                        className="col-span-1 p-1.5 text-zinc-500 hover:text-red-400 flex justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Sponsor settings */}
              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <label className="flex items-center gap-2 text-xs font-bold text-amber-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={placeForm.isSponsor === true}
                    onChange={(e) => setPlaceForm({ ...placeForm, isSponsor: e.target.checked })}
                    className="accent-amber-500 w-4 h-4"
                  />
                  Mostrar en el carrusel de Sponsors (en pantallas de Áreas)
                </label>
                {placeForm.isSponsor && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="URL del banner sponsor (opcional; si queda vacío usa la 1ra foto)"
                      value={placeForm.sponsorBannerUrl || ''}
                      onChange={(e) => setPlaceForm({ ...placeForm, sponsorBannerUrl: e.target.value })}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                    />
                    <label className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-xs font-semibold text-zinc-200 cursor-pointer flex items-center gap-1.5">
                      {uploading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                      <span>Subir banner</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadSponsorBanner}
                        className="hidden"
                        disabled={uploading}
                      />
                    </label>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={placeForm.activo}
                  onChange={(e) => setPlaceForm({ ...placeForm, activo: e.target.checked })}
                  className="accent-emerald-500 w-4 h-4"
                />
                Visible en la app móvil
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setPlaceModalOpen(false)}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold rounded-xl flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" /> Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
