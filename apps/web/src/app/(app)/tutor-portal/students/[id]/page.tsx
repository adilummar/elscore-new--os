import { TutorStudentProfile } from '../../TutorStudentProfile';

export default function TutorStudentPage({ params }: { params: { id: string } }) {
  return <TutorStudentProfile id={params.id} />;
}
