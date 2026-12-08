import { ErrorAlert } from "../../components/alert/ErrorAlert";
import { fetcherApiCallback } from "../../lib/hooks/useApi";
import { fetchAllNews } from "../../api/api";
import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { NewsIndex } from "./components/NewsIndex";
import { NewsSinglePost } from "./components/NewsSinglePost";
import Loading from "../../components/common/loading";

export default function News() {
  const { data, error, errorStatus, call } = fetcherApiCallback(fetchAllNews);
  const { slug } = useParams<{ slug: string }>();

  useEffect(() => {
    // `call` records failures in `error`; it never rejects.
    void call();
  }, [call]);

  if (error !== null) return <ErrorAlert status={errorStatus} message={error} />;
  // `data` is null both before the fetch starts and while it's in flight.
  // Gating on it (rather than `loading`) keeps the first frame from flashing
  // an empty index or a "Post not found" for a slug that does exist.
  if (data === null) return <Loading />;

  // `/news` and `/news/:slug` both mount this page; only the latter has a slug.
  if (slug === undefined) return <NewsIndex data={data} />;

  const post = data.find((item) => item.id === slug);
  if (post === undefined) {
    return <ErrorAlert status={404} message="Post not found" />;
  }
  // Keyed so switching posts remounts the hash-scroll effect with the new content.
  return <NewsSinglePost key={post.id} post={post} />;
}
