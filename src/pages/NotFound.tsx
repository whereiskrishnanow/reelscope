import { Link } from 'react-router-dom';
import { SearchX } from 'lucide-react';
import { EmptyState } from '../components/ui';

export default function NotFound({ title = 'Page not found', body = 'That page doesn’t exist.' }: { title?: string; body?: string }) {
  return (
    <div className="card">
      <EmptyState
        icon={<SearchX size={24} />}
        title={title}
        body={body}
        action={
          <Link to="/" className="btn btn-secondary">
            Back to home
          </Link>
        }
      />
    </div>
  );
}
