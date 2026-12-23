import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { PublicLayout } from './components/Layout.jsx';
import { Loading } from './components/ui.jsx';
import { Home } from './pages/public/Home.jsx';
import { Doctors } from './pages/public/Doctors.jsx';
import { DoctorProfile } from './pages/public/DoctorProfile.jsx';
import { Book } from './pages/public/Book.jsx';
import { BookDone } from './pages/public/BookDone.jsx';
import { Contact, NotFound, Privacy, Terms, WaitlistLeave } from './pages/public/Static.jsx';
import { StatusPage } from './pages/public/StatusPage.jsx';

// Patient, staff, admin and doctor code is split out and never loaded on the home page (U-R16).
const MyBookings = lazy(() => import('./pages/patient/MyBookings.jsx'));
const StaffArea = lazy(() => import('./pages/staff/StaffArea.jsx'));

const fallback = (
  <div className="mx-auto max-w-sheet p-5">
    <Loading />
  </div>
);

export function App() {
  return (
    <Suspense fallback={fallback}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Home />} />
          <Route path="doctors" element={<Doctors />} />
          <Route path="doctors/:id" element={<DoctorProfile />} />
          <Route path="book" element={<Book />} />
          <Route path="book/done" element={<BookDone />} />
          <Route path="my-bookings" element={<MyBookings />} />
          <Route path="contact" element={<Contact />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="terms" element={<Terms />} />
          <Route path="status" element={<StatusPage />} />
          <Route path="waitlist/leave" element={<WaitlistLeave />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="staff/*" element={<StaffArea />} />
        <Route path="admin/*" element={<StaffArea area="admin" />} />
        <Route path="doctor/*" element={<StaffArea area="doctor" />} />
      </Routes>
    </Suspense>
  );
}
