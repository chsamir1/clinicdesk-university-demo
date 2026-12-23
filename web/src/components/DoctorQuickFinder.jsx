
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, CalendarDays, Search, Stethoscope, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './shadcn/command.jsx';

export function DoctorQuickFinder({ doctors }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const content = useRef(null);
  const navigate = useNavigate();
  const specialties = [...new Set(doctors.map((doctor) => doctor.specialty).filter(Boolean))].sort();
  useEffect(() => {
    const shortcut = (e) => {
      if (open || e.defaultPrevented || e.repeat || e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input, textarea, select, [role="textbox"]'))) return;
      e.preventDefault();
      trigger.current?.focus();
      setOpen(true);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [open]);
  const pick = (path) => {
    setOpen(false);
    navigate(path);
  };
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button ref={trigger} type="button" className="btn btn-quiet clinic-finder-trigger" aria-keyshortcuts="/">
          <Search size={17} aria-hidden="true" /> Quick finder <kbd aria-hidden="true">/</kbd>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="clinic-finder-overlay" />
        <Dialog.Content ref={content} className="clinic-finder-dialog" onOpenAutoFocus={(event) => {
          const input = content.current?.querySelector('[cmdk-input]');
          if (input) { event.preventDefault(); input.focus(); }
        }}>
          <div className="clinic-finder-heading">
            <div>
              <p className="clinic-kicker">ClinicDesk directory</p>
              <Dialog.Title>Find a doctor</Dialog.Title>
              <Dialog.Description>Search by doctor name or specialty. Choose a result to open it.</Dialog.Description>
            </div>
            <Dialog.Close type="button" className="iconbtn" aria-label="Close quick finder"><X size={19} aria-hidden="true" /></Dialog.Close>
          </div>
          <Command label="ClinicDesk doctor and specialty search">
            <CommandInput aria-label="Doctor name or specialty" placeholder="Try dentist or Dr. Aamir" />
            <CommandList>
              <CommandEmpty>No results. Try a doctor’s surname or specialty.</CommandEmpty>
              {doctors.length > 0 && <CommandGroup heading="Doctors">
                {doctors.map((doctor) => !!doctor.name && (
                  <CommandItem key={doctor.id} value={`doctor:${doctor.id}`} keywords={[doctor.name, doctor.specialty || '']} onSelect={() => pick(`/doctors/${doctor.id}`)}>
                    <Stethoscope size={17} aria-hidden="true" />
                    <span className="clinic-finder-text"><strong>{doctor.name}</strong><small>{doctor.specialty}</small></span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </CommandItem>
                ))}
              </CommandGroup>}
              {specialties.length > 0 && <CommandGroup heading="Specialties">
                {specialties.map((specialty) => (
                  <CommandItem key={specialty} value={`specialty:${specialty}`} onSelect={() => pick(`/doctors?specialty=${encodeURIComponent(specialty)}`)}>
                    <Search size={16} aria-hidden="true" />
                    <span className="clinic-finder-text">{specialty}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </CommandItem>
                ))}
              </CommandGroup>}
              <CommandGroup heading="Appointments">
                <CommandItem value="book-an-appointment" keywords={['book appointment visit']} onSelect={() => pick('/book')}>
                  <CalendarDays size={17} aria-hidden="true" /> <span className="clinic-finder-text">Book an appointment</span><ArrowRight size={15} aria-hidden="true" />
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
          <p className="clinic-finder-footer"><kbd>↑ ↓</kbd> Move <kbd>Enter</kbd> Open <kbd>Esc</kbd> Close</p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
